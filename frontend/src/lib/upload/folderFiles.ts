/**
 * Folder uploads: turn a picked or dropped folder into the files inside it,
 * and sort out which of those Sapling can take.
 *
 * A folder is never uploaded as a folder. Every supported file in it (and in
 * its subfolders) becomes its own upload, exactly as if the student had
 * picked those files one by one. Hidden and system files (`.DS_Store`,
 * `Thumbs.db`, Office's `~$` lock files, anything under a dot-folder such as
 * `.git/`) are skipped without a word; other unsupported files are counted so
 * the caller can say how many were left out.
 */
import { UPLOAD_ALLOWED, UPLOAD_MAX_BYTES } from "@/lib/uploadLimits";

/**
 * The most files one pick or drop adds. The server allows 30 uploads per
 * student per 10 minutes (`abuse_limits.DOCUMENT_UPLOAD`), so a big folder
 * past this would mostly come back refused.
 */
export const UPLOAD_BATCH_MAX = 20;

/** Spread on an `<input type="file">` to make it pick a folder. */
export const FOLDER_INPUT_PROPS = { webkitdirectory: "", directory: "" } as Record<string, string>;

const SYSTEM_NAMES = new Set(["thumbs.db", "desktop.ini", "icon\r"]);

function isHiddenSegment(name: string): boolean {
  return name.startsWith(".") || name.startsWith("~$") || SYSTEM_NAMES.has(name.toLowerCase());
}

/** True for files nobody means to upload: dotfiles, OS clutter, lock files. */
export function isIgnoredFile(file: File): boolean {
  const path = file.webkitRelativePath || file.name;
  return path.split("/").some(isHiddenSegment);
}

/* ---- drag and drop ------------------------------------------------------ */

/** The slice of the File and Directory Entries API a drop needs. */
interface Entry {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
}
interface FileEntry extends Entry {
  file: (ok: (f: File) => void, fail?: (e: unknown) => void) => void;
}
interface DirEntry extends Entry {
  createReader: () => {
    readEntries: (ok: (entries: Entry[]) => void, fail?: (e: unknown) => void) => void;
  };
}

/** What reading a drop found: the files, and what it could not tell. */
export interface DroppedFiles {
  files: File[];
  /** Files, or folders, the browser would not hand over. */
  unreadable: number;
  /** Reading stopped at `DROP_READ_LIMIT`: there may be more in the folder. */
  truncated: boolean;
}

function readFile(entry: FileEntry): Promise<File | null> {
  return new Promise(resolve => entry.file(resolve, () => resolve(null)));
}

/**
 * Every entry in a directory: `readEntries` hands them out in batches. A
 * batch that fails ends the listing early, and says so.
 */
async function readAll(dir: DirEntry): Promise<{ entries: Entry[]; failed: boolean }> {
  const reader = dir.createReader();
  const entries: Entry[] = [];
  for (;;) {
    const batch = await new Promise<Entry[] | null>(resolve => reader.readEntries(resolve, () => resolve(null)));
    if (batch === null) return { entries, failed: true };
    if (!batch.length) return { entries, failed: false };
    entries.push(...batch);
  }
}

async function walk(entry: Entry, out: DroppedFiles, limit: number): Promise<void> {
  if (isHiddenSegment(entry.name)) return;
  if (out.files.length >= limit) {
    out.truncated = true;
    return;
  }
  if (entry.isFile) {
    const file = await readFile(entry as FileEntry);
    if (file) out.files.push(file);
    else out.unreadable++;
    return;
  }
  if (entry.isDirectory) {
    const { entries, failed } = await readAll(entry as DirEntry);
    if (failed) out.unreadable++;
    for (const child of entries) {
      await walk(child, out, limit);
      if (out.truncated) return;
    }
  }
}

/**
 * How far a dropped folder is read. Unsupported files count toward it, so it
 * sits well above the batch cap; it only stops a drop of a whole drive.
 */
export const DROP_READ_LIMIT = 500;

/**
 * The files in a drop, with any dropped folders opened up. Call it straight
 * from the `drop` handler: the browser empties the DataTransfer once the
 * handler returns, so the entries are taken before the first `await`.
 * Browsers without the entries API get the drop's plain file list.
 */
export function filesFromDrop(dt: DataTransfer): Promise<DroppedFiles> {
  const items = dt.items ? Array.from(dt.items) : [];
  const entries = items
    .filter(it => it.kind === "file")
    .map(it => (it as DataTransferItem & { webkitGetAsEntry?: () => Entry | null }).webkitGetAsEntry?.() ?? null);
  const plain = Array.from(dt.files || []);
  if (!entries.length || entries.some(e => !e) || !entries.some(e => e!.isDirectory)) {
    return Promise.resolve({ files: plain, unreadable: 0, truncated: false });
  }
  return (async () => {
    const out: DroppedFiles = { files: [], unreadable: 0, truncated: false };
    for (const entry of entries) {
      await walk(entry!, out, DROP_READ_LIMIT);
      if (out.truncated) break;
    }
    return out;
  })();
}

/* ---- sorting ------------------------------------------------------------ */

/**
 * The file under its own name only. Chromium sends a folder-picked file with
 * its path inside the folder as the upload's filename ("course/week2/x.pdf"),
 * which would be stored as the document's name. A new File over the same
 * bytes has no relative path, so it goes up as "x.pdf". Nothing is copied.
 */
export function withoutFolderPath(file: File): File {
  if (!file.webkitRelativePath) return file;
  return new File([file], file.name, { type: file.type, lastModified: file.lastModified });
}

export interface SortedUpload {
  /** The files to upload, at most `max`. */
  files: File[];
  /** Not PDF / DOCX / PPTX / XLSX. */
  unsupported: number;
  /** Over the size limit. */
  tooBig: number;
  /** Supported files left out because the batch was full. */
  overflow: number;
  /** From a drop: files the browser would not hand over. */
  unreadable: number;
  /** From a drop: reading stopped before the end of the folder. */
  truncated: boolean;
}

/**
 * Keep the files Sapling can upload, up to `max`, and count the rest. A
 * drop's own notes (unreadable files, a folder read only in part) ride along.
 */
export function sortUploadable(
  files: File[],
  max: number = UPLOAD_BATCH_MAX,
  drop?: Pick<DroppedFiles, "unreadable" | "truncated">,
): SortedUpload {
  const out: SortedUpload = {
    files: [], unsupported: 0, tooBig: 0, overflow: 0,
    unreadable: drop?.unreadable ?? 0, truncated: drop?.truncated ?? false,
  };
  for (const f of files) {
    if (isIgnoredFile(f)) continue;
    if (!UPLOAD_ALLOWED.test(f.name)) out.unsupported++;
    else if (f.size > UPLOAD_MAX_BYTES) out.tooBig++;
    else if (out.files.length >= max) out.overflow++;
    else out.files.push(withoutFolderPath(f));
  }
  return out;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Why the batch overflowed: what was added (if anything) and the cap. */
function overflowNote(s: SortedUpload, max: number): string {
  const left = plural(s.overflow, "file was", "files were");
  return s.files.length
    ? `Added ${plural(s.files.length, "file", "files")}; ${left} left out (${max} at a time).`
    : `${left[0].toUpperCase()}${left.slice(1)} left out: ${max} at a time.`;
}

/**
 * One sentence on what was left out, or null when nothing was. `max` is the
 * cap the student sees (the modal's 5, the Library's 20), which can be more
 * than this pick had room for.
 */
export function skippedMessage(s: SortedUpload, max: number = UPLOAD_BATCH_MAX): string | null {
  const parts: string[] = [];
  if (s.overflow) parts.push(overflowNote(s, max));
  if (s.unsupported) parts.push(`Skipped ${plural(s.unsupported, "file", "files")} that ${s.unsupported === 1 ? "isn't" : "aren't"} PDF, DOCX, PPTX or XLSX.`);
  if (s.tooBig) parts.push(`Skipped ${plural(s.tooBig, "file", "files")} over 100 MB.`);
  if (s.unreadable) parts.push(`Couldn't read ${plural(s.unreadable, "item", "items")} in the folder.`);
  if (s.truncated) parts.push(`Only the first ${DROP_READ_LIMIT} files in the folder were read.`);
  return parts.length ? parts.join(" ") : null;
}
