import { describe, expect, it } from "vitest";

import { DROP_READ_LIMIT, filesFromDrop, isIgnoredFile, skippedMessage, sortUploadable } from "./folderFiles";

/** A File as a folder pick gives it: `webkitRelativePath` set. */
function inFolder(path: string, size = 10): File {
  const f = new File(["x".repeat(Math.min(size, 10))], path.split("/").pop()!);
  Object.defineProperty(f, "webkitRelativePath", { value: path });
  if (size > 10) Object.defineProperty(f, "size", { value: size });
  return f;
}

describe("sortUploadable", () => {
  it("keeps supported files from a folder and counts the rest", () => {
    const s = sortUploadable([
      inFolder("CS 132/week1.pdf"),
      inFolder("CS 132/slides/lec2.PPTX"),
      inFolder("CS 132/photo.png"),
      inFolder("CS 132/huge.pdf", 101 * 1024 * 1024),
    ]);
    expect(s.files.map(f => f.name)).toEqual(["week1.pdf", "lec2.PPTX"]);
    expect(s).toMatchObject({ unsupported: 1, tooBig: 1, overflow: 0 });
  });

  it("skips hidden and system files without counting them", () => {
    const s = sortUploadable([
      inFolder("notes/.DS_Store"),
      inFolder("notes/~$draft.docx"),
      inFolder("notes/.git/old.pdf"),
      inFolder("notes/Thumbs.db"),
      inFolder("notes/real.docx"),
    ]);
    expect(s.files.map(f => f.name)).toEqual(["real.docx"]);
    expect(skippedMessage(s)).toBeNull();
  });

  it("stops at the batch cap and says how many were left out", () => {
    const files = Array.from({ length: 7 }, (_, i) => inFolder(`f/${i}.pdf`));
    const s = sortUploadable(files, 5);
    expect(s.files).toHaveLength(5);
    expect(skippedMessage(s, 5)).toBe("Added 5 files; 2 files were left out (5 at a time).");
  });

  it("counts what this pick added, not the cap, when rows were already there", () => {
    const files = Array.from({ length: 4 }, (_, i) => inFolder(`f/${i}.pdf`));
    expect(skippedMessage(sortUploadable(files, 2), 5)).toBe(
      "Added 2 files; 2 files were left out (5 at a time).",
    );
    expect(skippedMessage(sortUploadable(files.slice(0, 1), 0), 5)).toBe(
      "1 file was left out: 5 at a time.",
    );
  });

  it("names one skipped type plainly", () => {
    expect(skippedMessage(sortUploadable([inFolder("a/x.png")]))).toBe(
      "Skipped 1 file that isn't PDF, DOCX, PPTX or XLSX.",
    );
  });

  it("uploads a folder-picked file under its own name, not its path in the folder", () => {
    const s = sortUploadable([inFolder("course/week2/notes.pdf")]);
    expect(s.files[0].name).toBe("notes.pdf");
    expect(s.files[0].webkitRelativePath || "").toBe("");
    expect(s.files[0].size).toBe(inFolder("course/week2/notes.pdf").size);
  });

  it("does not treat a plain dotted filename as hidden", () => {
    expect(isIgnoredFile(new File(["x"], "lec.1.pdf"))).toBe(false);
  });
});

/** A fake directory tree in the shape of the entries API. */
function fileEntry(name: string) {
  return { isFile: true, isDirectory: false, name, file: (ok: (f: File) => void) => ok(new File(["x"], name)) };
}
function dirEntry(name: string, children: unknown[]) {
  return {
    isFile: false, isDirectory: true, name,
    createReader: () => {
      // Hands out two at a time, like Chrome's batches.
      let i = 0;
      return { readEntries: (ok: (e: unknown[]) => void) => { ok(children.slice(i, i + 2)); i += 2; } };
    },
  };
}
function drop(entries: unknown[], files: File[] = []) {
  return {
    items: entries.map(e => ({ kind: "file", webkitGetAsEntry: () => e })),
    files,
  } as unknown as DataTransfer;
}

describe("filesFromDrop", () => {
  it("opens a dropped folder, subfolders and every batch included", async () => {
    const tree = dirEntry("course", [
      fileEntry("a.pdf"), fileEntry("b.pdf"), fileEntry("c.pdf"),
      dirEntry("week2", [fileEntry("d.pptx")]),
      dirEntry(".git", [fileEntry("e.pdf")]),
    ]);
    const got = await filesFromDrop(drop([tree]));
    expect(got.files.map(f => f.name)).toEqual(["a.pdf", "b.pdf", "c.pdf", "d.pptx"]);
    expect(got).toMatchObject({ unreadable: 0, truncated: false });
  });

  it("returns the plain file list when nothing dropped is a folder", async () => {
    const plain = [new File(["x"], "z.pdf")];
    expect((await filesFromDrop(drop([fileEntry("z.pdf")], plain))).files.map(f => f.name)).toEqual(["z.pdf"]);
  });

  it("falls back to the file list without the entries API", async () => {
    const plain = [new File(["x"], "z.pdf")];
    const dt = { items: [{ kind: "file" }], files: plain } as unknown as DataTransfer;
    expect((await filesFromDrop(dt)).files.map(f => f.name)).toEqual(["z.pdf"]);
  });

  it("counts a file or folder the browser would not hand over, and keeps the rest", async () => {
    const broken = { isFile: true, isDirectory: false, name: "locked.pdf", file: (_ok: unknown, fail: (e: unknown) => void) => fail(new Error("denied")) };
    // Lists one batch, then fails: the listing ended early, not normally.
    let calls = 0;
    const flaky = {
      isFile: false, isDirectory: true, name: "week3",
      createReader: () => ({
        readEntries: (ok: (e: unknown[]) => void, fail: (e: unknown) => void) => {
          if (calls++ === 0) ok([fileEntry("g.pdf")]);
          else fail(new Error("gone"));
        },
      }),
    };
    const got = await filesFromDrop(drop([dirEntry("course", [fileEntry("a.pdf"), broken, flaky])]));
    expect(got.files.map(f => f.name)).toEqual(["a.pdf", "g.pdf"]);
    expect(got.unreadable).toBe(2);
    expect(skippedMessage(sortUploadable(got.files, undefined, got))).toBe("Couldn't read 2 items in the folder.");
  });

  it("says when it stopped reading a very large folder", async () => {
    const many = Array.from({ length: DROP_READ_LIMIT + 1 }, (_, i) => fileEntry(`${i}.png`));
    const got = await filesFromDrop(drop([dirEntry("drive", many)]));
    expect(got.files).toHaveLength(DROP_READ_LIMIT);
    expect(got.truncated).toBe(true);
    expect(skippedMessage(sortUploadable(got.files, undefined, got))).toContain(
      `Only the first ${DROP_READ_LIMIT} files in the folder were read.`,
    );
  });

  it("a folder of exactly the limit is read whole", async () => {
    const got = await filesFromDrop(drop([dirEntry("d", Array.from({ length: DROP_READ_LIMIT }, (_, i) => fileEntry(`${i}.pdf`)))]));
    expect(got.truncated).toBe(false);
  });
});
