// @vitest-environment jsdom
/**
 * The composer's "+" (owner, 2026-12-06): a popover of the student's Library files
 * (the course's, or all of them by course), searched by name, several picked
 * at once from a multi-select list (axe clean: no search field inside a menu),
 * with "Upload a file" last; the picked files as removable chips in
 * the composer, sent with the message, and shown under the student's bubble,
 * after a reload too. Also the Stop button's square.
 */
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ChatPanel, type ChatMsg } from "./ChatPanel";
import { ATTACHED_FILES_MAX } from "@/lib/inputLimits";
import { attachGroups, type AttachSource } from "./AttachPicker";
import { toChat } from "@/lib/learn/messages";
import { MessageBox } from "../learn/chat/MessageBox";

vi.mock("next/link", () => ({
  default: React.forwardRef<HTMLAnchorElement, React.AnchorHTMLAttributes<HTMLAnchorElement>>(function LinkStub(props, ref) {
    return <a ref={ref} {...props} />;
  }),
}));
vi.mock("./MarkdownChat", () => ({ MarkdownChat: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));

afterEach(cleanup);

const DOCS = [
  { id: "d1", file_name: "Lecture 3 - Stacks.pdf", course_id: "cs" },
  { id: "d2", file_name: "Recursion notes.md", course_id: "cs" },
  { id: "d3", file_name: "Eigenvalues.pdf", course_id: "ma" },
];
const COURSES = [
  { course_id: "cs", course_code: "CS 112", course_name: "Data Structures" },
  { course_id: "ma", course_code: "MA 242", course_name: "Linear Algebra" },
];
const SOURCE: AttachSource = { documents: DOCS, courseId: "cs", courses: COURSES, uploadHref: "/library" };

function panel(over: Partial<React.ComponentProps<typeof ChatPanel>> = {}) {
  const onSend = vi.fn();
  render(<ChatPanel messages={[]} onSend={onSend} attach={SOURCE} {...over} />);
  return { onSend, field: screen.getByTestId("tutor-input") as HTMLTextAreaElement };
}

async function openMenu() {
  fireEvent.click(screen.getByTestId("tutor-attach"));
  return screen.findByTestId("tutor-attach-menu");
}

describe("the composer's +", () => {
  it("opens a popover of the course's files on its search field, with Upload a file last", async () => {
    panel();
    const plus = screen.getByTestId("tutor-attach");
    expect(plus).toHaveAccessibleName("Attach material");
    const menu = await openMenu();
    expect(document.activeElement).toBe(screen.getByTestId("tutor-attach-search"));
    expect(within(menu).getByTestId("tutor-attach-file-d1")).toBeTruthy();
    expect(within(menu).getByTestId("tutor-attach-file-d2")).toBeTruthy();
    expect(within(menu).queryByTestId("tutor-attach-file-d3")).toBeNull(); // another course's
    const name = within(screen.getByTestId("tutor-attach-file-d1")).getByText("Lecture 3 - Stacks.pdf");
    expect(name).toHaveAttribute("title", "Lecture 3 - Stacks.pdf");
    expect(name.className).toContain("truncate");
    const upload = screen.getByTestId("tutor-attach-upload");
    expect(upload.getAttribute("href")).toBe("/library");
    expect(upload.textContent).toBe("Upload a file");
    // a dialog holding a search field and a multi-select list, never a menu
    expect(menu).toHaveAttribute("role", "dialog");
    expect(menu).toHaveAccessibleName("Attach from your library");
    expect(menu.querySelector('[role="menu"]')).toBeNull();
    const list = within(menu).getByRole("listbox", { name: "Your files" });
    expect(list).toHaveAttribute("aria-multiselectable", "true");
    expect(within(list).getAllByRole("option").map((o) => o.dataset.testid)).toEqual(["tutor-attach-file-d1", "tutor-attach-file-d2"]);
    const focusable = menu.querySelectorAll("input, a, [tabindex='0']");
    expect(focusable[focusable.length - 1]).toBe(upload);
  });

  it("is worked from the keyboard: Down into the list, Space and Enter pick, a letter searches, Tab to Upload, Escape back to +", async () => {
    panel();
    await openMenu();
    const search = screen.getByTestId("tutor-attach-search");
    const d1 = screen.getByTestId("tutor-attach-file-d1");
    const d2 = screen.getByTestId("tutor-attach-file-d2");
    // one tab stop in the list (its first option), so Tab goes search, list, Upload a file
    expect([d1.tabIndex, d2.tabIndex]).toEqual([0, -1]);
    fireEvent.keyDown(search, { key: "ArrowDown" });
    expect(document.activeElement).toBe(d1);
    fireEvent.keyDown(d1, { key: " " });
    expect(d1).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(d1, { key: "ArrowDown" });
    expect(document.activeElement).toBe(d2);
    expect([d1.tabIndex, d2.tabIndex]).toEqual([-1, 0]);
    fireEvent.keyDown(d2, { key: "Enter" });
    expect(d2).toHaveAttribute("aria-selected", "true");
    expect(screen.getAllByTestId(/^tutor-attached-/)).toHaveLength(2);
    fireEvent.keyDown(d2, { key: "Enter" });
    expect(d2).toHaveAttribute("aria-selected", "false");
    fireEvent.keyDown(d2, { key: "Home" });
    expect(document.activeElement).toBe(d1);
    fireEvent.keyDown(d1, { key: "ArrowUp" }); // up from the first: the search field
    expect(document.activeElement).toBe(search);
    fireEvent.keyDown(search, { key: "ArrowDown" });
    fireEvent.keyDown(d1, { key: "r" }); // a letter: back to the field, searching with it
    expect(document.activeElement).toBe(search);
    expect((search as HTMLInputElement).value).toBe("r");
    // Escape closes it and gives the focus back to "+"
    fireEvent.change(search, { target: { value: "" } });
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("tutor-attach-menu")).toBeNull());
    expect(document.activeElement).toBe(screen.getByTestId("tutor-attach"));
  });

  it("searches the files by name", async () => {
    panel();
    await openMenu();
    fireEvent.change(screen.getByTestId("tutor-attach-search"), { target: { value: "recur" } });
    expect(screen.queryByTestId("tutor-attach-file-d1")).toBeNull();
    expect(screen.getByTestId("tutor-attach-file-d2")).toBeTruthy();
    fireEvent.change(screen.getByTestId("tutor-attach-search"), { target: { value: "zzz" } });
    expect(screen.getByTestId("tutor-attach-empty").textContent).toBe("No files match.");
  });

  it("picks several, keeps the popover open, and shows each as a removable chip in the card", async () => {
    panel();
    await openMenu();
    fireEvent.click(screen.getByTestId("tutor-attach-file-d1"));
    fireEvent.click(screen.getByTestId("tutor-attach-file-d2"));
    expect(screen.getByTestId("tutor-attach-menu")).toBeTruthy(); // still open
    expect(screen.getByTestId("tutor-attach-file-d1")).toHaveAttribute("aria-selected", "true");
    const chips = screen.getByTestId("tutor-attached");
    expect(screen.getByTestId("tutor-composer").contains(chips)).toBe(true);
    expect(within(chips).getAllByRole("listitem").map((li) => li.textContent?.trim())).toEqual(["Lecture 3 - Stacks.pdf", "Recursion notes.md"]);
    // picking one again takes it off
    fireEvent.click(screen.getByTestId("tutor-attach-file-d2"));
    expect(screen.queryByTestId("tutor-attached-d2")).toBeNull();
    // the chip's ×
    fireEvent.click(within(screen.getByTestId("tutor-attached-d1")).getByRole("button", { name: "Remove Lecture 3 - Stacks.pdf" }));
    expect(screen.queryByTestId("tutor-attached")).toBeNull();
  });

  it("sends the picked files with the message, then clears them", async () => {
    const { onSend, field } = panel();
    await openMenu();
    fireEvent.click(screen.getByTestId("tutor-attach-file-d2"));
    fireEvent.change(field, { target: { value: "explain this" } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(onSend).toHaveBeenCalledWith("explain this", [{ id: "d2", name: "Recursion notes.md" }], []);
    expect(screen.queryByTestId("tutor-attached")).toBeNull();
  });

  it("takes at most five files", () => {
    const many = Array.from({ length: ATTACHED_FILES_MAX + 1 }, (_, i) => ({ id: `f${i}`, file_name: `File ${i}.pdf`, course_id: "cs" }));
    panel({ attach: { ...SOURCE, documents: many } });
    return openMenu().then(() => {
      for (let i = 0; i < ATTACHED_FILES_MAX; i += 1) fireEvent.click(screen.getByTestId(`tutor-attach-file-f${i}`));
      const sixth = screen.getByTestId(`tutor-attach-file-f${ATTACHED_FILES_MAX}`);
      expect(sixth).toHaveAttribute("aria-disabled", "true");
      fireEvent.click(sixth);
      expect(sixth).toHaveAttribute("aria-selected", "false");
      expect(screen.getAllByTestId(/^tutor-attached-/)).toHaveLength(ATTACHED_FILES_MAX);
    });
  });

  it("with no course lists every file, grouped by course", () => {
    const groups = attachGroups({ ...SOURCE, courseId: null }, "");
    expect(groups.map((g) => [g.label, g.docs.map((d) => d.id)])).toEqual([["CS 112", ["d1", "d2"]], ["MA 242", ["d3"]]]);
    expect(attachGroups({ ...SOURCE, courseId: null }, "eigen").filter((g) => g.docs.length).map((g) => g.label)).toEqual(["MA 242"]);
  });

  it("says when the files are loading, and is not there while the Library is hidden", async () => {
    panel({ attach: { ...SOURCE, documents: null } });
    await openMenu();
    expect(screen.getByTestId("tutor-attach-empty").textContent).toBe("Loading your files…");
    cleanup();
    // no files: "in this course" only when the box is in one
    panel({ attach: { ...SOURCE, documents: [] } });
    await openMenu();
    expect(screen.getByTestId("tutor-attach-empty").textContent).toBe("No files in this course yet.");
    cleanup();
    panel({ attach: { ...SOURCE, documents: [], courseId: null } });
    await openMenu();
    expect(screen.getByTestId("tutor-attach-empty").textContent).toBe("No files yet.");
    cleanup();
    panel({ attach: { ...SOURCE, uploadHref: null } });
    expect(screen.queryByTestId("tutor-attach")).toBeNull();
  });

  it("the sent message shows its files under the bubble, after a reload too", () => {
    const reloaded = toChat([
      { id: "m1", role: "user", content: "explain this", attachments: [{ id: "d1", name: "Lecture 3 - Stacks.pdf" }] },
      { id: "m2", role: "assistant", content: "Here it is." },
    ]);
    expect(reloaded[0].attachments).toEqual([{ id: "d1", name: "Lecture 3 - Stacks.pdf" }]);
    expect(reloaded[1]).not.toHaveProperty("attachments");
    panel({ messages: reloaded as ChatMsg[] });
    const sent = screen.getByTestId("tutor-sent-files");
    expect(within(sent).getByTestId("tutor-sent-file-d1").textContent).toBe("Lecture 3 - Stacks.pdf");
    // under the student's own bubble
    expect(sent.previousElementSibling?.getAttribute("data-role")).toBe("user");
  });
});

describe("the Tutor's message box (home and course page)", () => {
  it("has the + too, and what is picked starts the chat with it", async () => {
    const onSend = vi.fn();
    render(<MessageBox placeholder="Ask…" busy={false} onSend={onSend} attach={SOURCE} testId="chat-home-box" />);
    await openMenu();
    fireEvent.click(screen.getByTestId("tutor-attach-file-d1"));
    expect(screen.getByTestId("chat-home-box").contains(screen.getByTestId("tutor-attached-d1"))).toBe(true);
    fireEvent.change(screen.getByTestId("chat-home-box-input"), { target: { value: "what is in this?" } });
    fireEvent.click(screen.getByTestId("chat-home-box-send"));
    expect(onSend).toHaveBeenCalledWith("what is in this?", [{ id: "d1", name: "Lecture 3 - Stacks.pdf" }], []);
  });
});

describe("Stop", () => {
  it("is a solid square, about 11px, centred in the 32px accent circle", () => {
    panel({ streamingText: "", onStop: vi.fn() });
    const stop = screen.getByTestId("tutor-stop");
    expect(stop).toHaveAccessibleName("Stop response");
    expect(stop.className).toContain("size-8");
    expect(stop.className).toContain("bg-accent");
    const square = screen.getByTestId("tutor-stop-square");
    expect(square.className).toContain("size-2.75");
    expect(square.className).toContain("bg-current");
    expect(stop.className).toContain("items-center");
    expect(stop.className).toContain("justify-center");
  });
});
