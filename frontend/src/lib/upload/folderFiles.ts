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

function readFile(entry: FileEntry): Promise<File | null> {
  return new Promise(resolve => entry.file(resolve, () => resolve(null)));
}

/** Every entry in a directory: `readEntries` hands them out in batches. */
async function readAll(dir: DirEntry): Promise<Entry[]> {
  const reader = dir.createReader();
  const out: Entry[] = [];
  for (;;) {
    const batch = await new Promise<Entry[]>(resolve => reader.readEntries(resolve, () => resolve([])));
    if (!batch.length) return out;
    out.push(...batch);
  }
}

async function walk(entry: Entry, out: File[], limit: number): Promise<void> {
  if (out.length >= limit || isHiddenSegment(entry.name)) return;
  if (entry.isFile) {
    const file = await readFile(entry as FileEntry);
    if (file) out.push(file);
    return;
  }
  if (entry.isDirectory) {
    for (const child of await readAll(entry as DirEntry)) {
      await walk(child, out, limit);
      if (out.length >= limit) return;
    }
  }
}

/**
 * How far a dropped folder is read. Unsupported files count toward it, so it
 * sits well above the batch cap; it only stops a drop of a whole drive.
 */
const DROP_READ_LIMIT = 500;

/**
 * The files in a drop, with any dropped folders opened up. Call it straight
 * from the `drop` handler: the browser empties the DataTransfer once the
 * handler returns, so the entries are taken before the first `await`.
 * Browsers without the entries API get the drop's plain file list.
 */
export function filesFromDrop(dt: DataTransfer): Promise<File[]> {
  const items = dt.items ? Array.from(dt.items) : [];
  const entries = items
    .filter(it => it.kind === "file")
    .map(it => (it as DataTransferItem & { webkitGetAsEntry?: () => Entry | null }).webkitGetAsEntry?.() ?? null);
  const plain = Array.from(dt.files || []);
  if (!entries.length || entries.some(e => !e) || !entries.some(e => e!.isDirectory)) {
    return Promise.resolve(plain);
  }
  return (async () => {
    const out: File[] = [];
    for (const entry of entries) await walk(entry!, out, DROP_READ_LIMIT);
    return out;
  })();
}

/* ---- sorting ------------------------------------------------------------ */

export interface SortedUpload {
  /** The files to upload, at most `max`. */
  files: File[];
  /** Not PDF / DOCX / PPTX / XLSX. */
  unsupported: number;
  /** Over the size limit. */
  tooBig: number;
  /** Supported files left out because the batch was full. */
  overflow: number;
}

/** Keep the files Sapling can upload, up to `max`, and count the rest. */
export function sortUploadable(files: File[], max: number = UPLOAD_BATCH_MAX): SortedUpload {
  const out: SortedUpload = { files: [], unsupported: 0, tooBig: 0, overflow: 0 };
  for (const f of files) {
    if (isIgnoredFile(f)) continue;
    if (!UPLOAD_ALLOWED.test(f.name)) out.unsupported++;
    else if (f.size > UPLOAD_MAX_BYTES) out.tooBig++;
    else if (out.files.length >= max) out.overflow++;
    else out.files.push(f);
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
  return parts.length ? parts.join(" ") : null;
}
