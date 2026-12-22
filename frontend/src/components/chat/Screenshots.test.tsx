// @vitest-environment jsdom
/**
 * Screenshots in the composer (components/chat/Screenshots.tsx): pasted,
 * dropped or picked, uploaded at once so the id is ready before the message,
 * removable, capped, and shown again under the student's bubble — from the
 * owner-checked route, never a bucket URL.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ChatPanel, type ChatMsg } from "./ChatPanel";
import { ATTACHED_SCREENSHOTS_MAX } from "@/lib/inputLimits";
import { imageFilesOf } from "./Screenshots";

const uploadScreenshot = vi.hoisted(() => vi.fn());
const deleteScreenshot = vi.hoisted(() => vi.fn());
// The real one needs createImageBitmap and a canvas, neither of which jsdom
// has; it is pinned on its own in lib/screenshotShrink.test.ts. Here it
// stands for "what the composer uploads", which is its only job from
// this side.
const shrinkScreenshot = vi.hoisted(() => vi.fn());
vi.mock("@/lib/screenshotShrink", () => ({ shrinkScreenshot }));
vi.mock("@/lib/api/loop", () => ({ uploadScreenshot, deleteScreenshot }));
vi.mock("./MarkdownChat", () => ({ MarkdownChat: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));

afterEach(cleanup);

beforeEach(() => {
  uploadScreenshot.mockReset();
  deleteScreenshot.mockReset();
  shrinkScreenshot.mockReset();
  shrinkScreenshot.mockImplementation(async (f: File) => f);
  deleteScreenshot.mockResolvedValue(undefined);
  let n = 0;
  uploadScreenshot.mockImplementation(async () => ({ id: `shot${++n}`, width: 800, height: 600 }));
  // jsdom has no object URLs
  URL.createObjectURL = vi.fn(() => "blob:preview");
  URL.revokeObjectURL = vi.fn();
});

const png = (name = "Screenshot.png") => new File([new Uint8Array([0x89, 0x50])], name, { type: "image/png" });

/** A File that claims `size` bytes without allocating them. */
const sized = (size: number, name = "big.png", type = "image/png") => {
  const f = new File([new Uint8Array(1)], name, { type });
  Object.defineProperty(f, "size", { value: size });
  return f;
};

function panel(over: Partial<React.ComponentProps<typeof ChatPanel>> = {}) {
  const onSend = vi.fn();
  render(<ChatPanel messages={[]} onSend={onSend} screenshotUser="u1" {...over} />);
  return { onSend, field: screen.getByTestId("tutor-input") as HTMLTextAreaElement };
}

/** A paste of `files`, as the browser delivers one. */
const paste = (field: HTMLElement, files: File[]) =>
  fireEvent.paste(field, { clipboardData: { files, items: [], getData: () => "" } });

// ── the three ways in ───────────────────────────────────────────────────────

describe("attaching a screenshot", () => {
  it("uploads a pasted image at once and shows its thumbnail", async () => {
    const { field } = panel();
    paste(field, [png()]);
    await waitFor(() => expect(uploadScreenshot).toHaveBeenCalledWith("u1", expect.any(File)));
    const tray = screen.getByTestId("tutor-screenshots");
    await waitFor(() => expect(within(tray).getByTestId("tutor-screenshot-shot1")).toBeTruthy());
    expect(within(tray).getByAltText("Screenshot 1").getAttribute("src")).toBe("blob:preview");
  });

  it("takes a dropped image too", async () => {
    panel();
    fireEvent.drop(screen.getByTestId("tutor-composer"), { dataTransfer: { files: [png()] } });
    await waitFor(() => expect(uploadScreenshot).toHaveBeenCalledTimes(1));
  });

  it("takes one picked with the camera button", async () => {
    panel();
    fireEvent.change(screen.getByTestId("tutor-screenshot-input"), { target: { files: [png()] } });
    await waitFor(() => expect(uploadScreenshot).toHaveBeenCalledTimes(1));
  });

  it("leaves a pasted or dropped NON-image alone", () => {
    const { field } = panel();
    const pdf = new File(["x"], "notes.pdf", { type: "application/pdf" });
    paste(field, [pdf]);
    fireEvent.drop(screen.getByTestId("tutor-composer"), { dataTransfer: { files: [pdf] } });
    expect(uploadScreenshot).not.toHaveBeenCalled();
    expect(screen.queryByTestId("tutor-screenshots")).toBeNull();
  });

  it("offers nothing at all without a student to attach for", () => {
    panel({ screenshotUser: undefined });
    expect(screen.queryByTestId("tutor-screenshot-button")).toBeNull();
  });

  it("offers nothing on an open written check: that box is answered, not chatted at", () => {
    panel({ answer: { label: "Your answer", hint: null, skip: null } as never });
    expect(screen.queryByTestId("tutor-screenshot-button")).toBeNull();
  });
});

describe("imageFilesOf", () => {
  it("keeps the images, in order, and tolerates no transfer at all", () => {
    const a = png("a.png");
    const b = new File(["x"], "b.txt", { type: "text/plain" });
    expect(imageFilesOf({ files: [a, b] } as unknown as DataTransfer)).toEqual([a]);
    expect(imageFilesOf(null)).toEqual([]);
  });
});

// ── sending ─────────────────────────────────────────────────────────────────

describe("sending", () => {
  it("sends the ids with the message, then clears the tray", async () => {
    const { onSend, field } = panel();
    paste(field, [png()]);
    await screen.findByTestId("tutor-screenshot-shot1");
    fireEvent.change(field, { target: { value: "what did I get wrong?" } });
    fireEvent.click(screen.getByTestId("tutor-send"));
    expect(onSend).toHaveBeenCalledWith("what did I get wrong?", [], ["shot1"]);
    expect(screen.queryByTestId("tutor-screenshots")).toBeNull();
    // sending is not removing: the message carries these ids, so the uploads stay
    expect(deleteScreenshot).not.toHaveBeenCalled();
  });

  it("waits for an upload rather than sending a message without its picture", async () => {
    let finish: (v: { id: string; width: number; height: number }) => void = () => {};
    uploadScreenshot.mockImplementationOnce(() => new Promise((res) => { finish = res; }));
    const { onSend, field } = panel();
    paste(field, [png()]);
    // The upload is one tick behind the paste now: the composer shrinks
    // the picture first (lib/screenshotShrink.ts), so `finish` is not the
    // upload's resolver until the upload has actually been made.
    await vi.waitFor(() => expect(uploadScreenshot).toHaveBeenCalled());
    fireEvent.change(field, { target: { value: "look" } });
    fireEvent.click(screen.getByTestId("tutor-send"));
    expect(onSend).not.toHaveBeenCalled();
    finish({ id: "shot9", width: 10, height: 10 });
    await screen.findByTestId("tutor-screenshot-shot9");
    fireEvent.click(screen.getByTestId("tutor-send"));
    expect(onSend).toHaveBeenCalledWith("look", [], ["shot9"]);
  });

  it("says so on a thumbnail whose upload failed, and sends without it", async () => {
    uploadScreenshot.mockRejectedValueOnce(new Error("415"));
    const { onSend, field } = panel();
    paste(field, [png()]);
    await screen.findByText("Couldn't attach");
    fireEvent.change(field, { target: { value: "anyway" } });
    fireEvent.click(screen.getByTestId("tutor-send"));
    expect(onSend).toHaveBeenCalledWith("anyway", [], []);
  });

  it("refuses an oversize file the shrink could not bring inside", async () => {
    const { field } = panel();
    paste(field, [sized(6 * 1024 * 1024)]);
    await screen.findByText("Too large (max 5 MB)");
    expect(uploadScreenshot).not.toHaveBeenCalled();
  });

  it("uploads a phone photo it CAN shrink instead of refusing it", async () => {
    // The case the limit was a dead end for: a 50 MP camera writes 8-12 MB
    // and the product has no resize to send the student to. The server was
    // going to scale it to 1568 px anyway.
    const shrunk = sized(140_000, "small.webp", "image/webp");
    shrinkScreenshot.mockResolvedValueOnce(shrunk);
    const { field } = panel();
    const photo = sized(9 * 1024 * 1024, "IMG_0001.jpg", "image/jpeg");
    paste(field, [photo]);
    await screen.findByTestId("tutor-screenshot-shot1");
    expect(screen.queryByText("Too large (max 5 MB)")).toBeNull();
    // What travels is the shrunk file; the student was given the photo.
    expect(shrinkScreenshot).toHaveBeenCalledWith(photo);
    expect(uploadScreenshot).toHaveBeenCalledWith("u1", shrunk);
  });
});

// ── the cap and removal ─────────────────────────────────────────────────────

describe("the cap", () => {
  it("takes at most ATTACHED_SCREENSHOTS_MAX and then disables the camera", async () => {
    const { field } = panel();
    paste(field, Array.from({ length: ATTACHED_SCREENSHOTS_MAX + 2 }, (_, i) => png(`s${i}.png`)));
    await waitFor(() => expect(uploadScreenshot).toHaveBeenCalledTimes(ATTACHED_SCREENSHOTS_MAX));
    const tray = await screen.findByTestId("tutor-screenshots");
    expect(within(tray).getAllByRole("listitem")).toHaveLength(ATTACHED_SCREENSHOTS_MAX);
    expect((screen.getByTestId("tutor-screenshot-button") as HTMLButtonElement).disabled).toBe(true);
  });

  it("removes one and frees its preview", async () => {
    const { field } = panel();
    paste(field, [png()]);
    await screen.findByTestId("tutor-screenshot-shot1");
    fireEvent.click(screen.getByLabelText("Remove screenshot 1"));
    expect(screen.queryByTestId("tutor-screenshots")).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:preview");
  });

  it("forgets the upload behind the thumbnail it removes", async () => {
    // The upload is eager, so by the time a student changes their mind the
    // bytes are already stored: a local-only Remove left them there until the
    // orphan sweep came for them a day later.
    const { field } = panel();
    paste(field, [png()]);
    await screen.findByTestId("tutor-screenshot-shot1");
    fireEvent.click(screen.getByLabelText("Remove screenshot 1"));
    expect(deleteScreenshot).toHaveBeenCalledWith("u1", "shot1");
  });

  it("removes a thumbnail that never uploaded without calling the route", async () => {
    uploadScreenshot.mockRejectedValueOnce(new Error("nope"));
    const { field } = panel();
    paste(field, [png()]);
    await screen.findByText("Couldn't attach");
    fireEvent.click(screen.getByLabelText("Remove screenshot 1"));
    expect(deleteScreenshot).not.toHaveBeenCalled();
  });
});

// ── the sent message ────────────────────────────────────────────────────────

describe("under the student's bubble", () => {
  const sent: ChatMsg[] = [
    { id: "m1", role: "user", content: "what did I get wrong?", screenshots: [{ id: "shot1", width: 800, height: 600 }] },
    { id: "m2", role: "assistant", content: "Here it is." },
  ];

  it("draws each from the owner-checked route, never a bucket URL", () => {
    panel({ messages: sent });
    const under = screen.getByTestId("tutor-sent-screenshots");
    const img = within(under).getByAltText("Screenshot 1");
    expect(img.getAttribute("src")).toBe("/api/learn/loop/screenshot/shot1?user_id=u1");
    expect(under.previousElementSibling?.getAttribute("data-role") ?? under.parentElement?.textContent).toBeTruthy();
  });

  it("shows nothing under a message that carried none", () => {
    panel({ messages: [sent[1]] });
    expect(screen.queryByTestId("tutor-sent-screenshots")).toBeNull();
  });
});

// ── full screen ─────────────────────────────────────────────────────────────

describe("opening a screenshot full screen", () => {
  const withShots = (...ids: string[]): ChatMsg[] => [
    { id: "m1", role: "user", content: "what did I get wrong?", screenshots: ids.map((id) => ({ id })) },
  ];
  const openFirst = () => fireEvent.click(screen.getByLabelText("View screenshot 1 full screen"));

  it("opens the sent image uncropped, from the same owner-checked route", () => {
    panel({ messages: withShots("shot1") });
    expect(screen.queryByTestId("image-lightbox")).toBeNull();
    openFirst();
    const full = screen.getByTestId("image-lightbox-image");
    expect(full.getAttribute("src")).toBe("/api/learn/loop/screenshot/shot1?user_id=u1");
    // the thumbnail crops; the full view must not
    expect(full.className).toContain("object-contain");
    expect(screen.getByTestId("image-lightbox").getAttribute("aria-modal")).toBe("true");
  });

  it("closes on Escape, on the close button, and on a click beside the picture", () => {
    panel({ messages: withShots("shot1") });

    openFirst();
    fireEvent.keyDown(screen.getByTestId("image-lightbox"), { key: "Escape" });
    expect(screen.queryByTestId("image-lightbox")).toBeNull();

    openFirst();
    fireEvent.click(screen.getByTestId("image-lightbox-close"));
    expect(screen.queryByTestId("image-lightbox")).toBeNull();

    openFirst();
    const backdrop = screen.getByTestId("image-lightbox").firstElementChild as HTMLElement;
    fireEvent.click(backdrop);
    expect(screen.queryByTestId("image-lightbox")).toBeNull();
  });

  it("steps through the message's other screenshots, and wraps", () => {
    panel({ messages: withShots("a", "b", "c") });
    openFirst();
    const shownId = () =>
      screen.getByTestId("image-lightbox-image").getAttribute("src")?.split("/").pop()?.split("?")[0];
    expect(shownId()).toBe("a");
    expect(screen.getByTestId("image-lightbox-count").textContent).toBe("1 of 3");

    fireEvent.click(screen.getByTestId("image-lightbox-next"));
    expect(shownId()).toBe("b");
    expect(screen.getByTestId("image-lightbox-count").textContent).toBe("2 of 3");

    const box = screen.getByTestId("image-lightbox");
    fireEvent.keyDown(box, { key: "ArrowRight" });
    expect(shownId()).toBe("c");
    fireEvent.keyDown(box, { key: "ArrowRight" }); // wraps past the end
    expect(shownId()).toBe("a");
    fireEvent.keyDown(box, { key: "ArrowLeft" }); // and back past the start
    expect(shownId()).toBe("c");
  });

  it("offers no arrows for a message that carried one", () => {
    panel({ messages: withShots("only") });
    openFirst();
    expect(screen.queryByTestId("image-lightbox-next")).toBeNull();
    expect(screen.queryByTestId("image-lightbox-count")).toBeNull();
  });

  it("opens a composer thumbnail too, from the student's own file", async () => {
    const { field } = panel();
    paste(field, [png()]);
    await screen.findByTestId("tutor-screenshot-shot1");
    openFirst();
    expect(screen.getByTestId("image-lightbox-image").getAttribute("src")).toBe("blob:preview");
  });

  it("keeps Remove working: it removes, and does not open the picture", async () => {
    const { field } = panel();
    paste(field, [png()]);
    await screen.findByTestId("tutor-screenshot-shot1");
    fireEvent.click(screen.getByLabelText("Remove screenshot 1"));
    expect(screen.queryByTestId("image-lightbox")).toBeNull();
    expect(screen.queryByTestId("tutor-screenshots")).toBeNull();
  });
});
