// @vitest-environment jsdom
/**
 * Admin → Journal: the article list (drafts marked), the publish switch,
 * delete behind a second click, writing a new article (the link follows the
 * title, problems are listed before anything is sent), loading one from
 * pasted JSON, and editing with the link fixed.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warn: vi.fn() }));
vi.mock("@/components/ToastProvider", () => ({ useToast: () => toast }));

const api = vi.hoisted(() => ({
  adminJournalArticles: vi.fn(),
  adminSaveJournalArticle: vi.fn(),
  adminDeleteJournalArticle: vi.fn(),
}));
vi.mock("@/lib/api", () => api);

import { JournalTab } from "./JournalTab";

const LIVE = {
  slug: "teachback-is-live", tag: "Release", cat: "release", publishedAt: "2026-11-02",
  art: { kind: "motif", motif: "teachback" }, title: "Teach-back is live", deck: "Explain it back.",
  body: [{ t: "p", text: "It is live." }], published: true,
  createdAt: "2026-11-02T00:00:00+00:00", updatedAt: "2026-11-02T00:00:00+00:00",
};
const DRAFT = { ...LIVE, slug: "a-draft", title: "A draft", published: false };

type Row = Record<string, unknown> & { slug: string };

/** The three calls over one list, as the backend keeps it: a save or a delete shows in the next read. */
function serve(initial: Row[]) {
  let rows = [...initial];
  api.adminJournalArticles.mockImplementation(async () => ({ articles: rows }));
  api.adminSaveJournalArticle.mockImplementation(async (slug: string, body: object) => {
    const article = { ...body, slug } as Row;
    rows = rows.some((r) => r.slug === slug) ? rows.map((r) => (r.slug === slug ? article : r)) : [article, ...rows];
    return { article };
  });
  api.adminDeleteJournalArticle.mockImplementation(async (slug: string) => {
    rows = rows.filter((r) => r.slug !== slug);
    return { deleted: slug };
  });
}

const input = (testid: string) => screen.getByTestId(testid) as HTMLInputElement;
const type = (testid: string, value: string) => fireEvent.change(screen.getByTestId(testid), { target: { value } });

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  Object.values(toast).forEach((f) => f.mockReset());
});
afterEach(cleanup);

describe("JournalTab", () => {
  it("lists every article, with drafts marked and a View link only on published ones", async () => {
    api.adminJournalArticles.mockResolvedValue({ articles: [LIVE, DRAFT] });
    render(<JournalTab />);
    const live = await screen.findByTestId("admin-journal-row-teachback-is-live");
    expect(live.textContent).toContain("Teach-back is live");
    expect(live.textContent).toContain("/news/teachback-is-live");
    expect(live.textContent).toContain("02 Nov 2026");
    expect(live.textContent).not.toContain("Draft");
    expect(within(live).getByTestId("admin-journal-view-teachback-is-live").getAttribute("href")).toBe("/news/teachback-is-live");
    const draft = screen.getByTestId("admin-journal-row-a-draft");
    expect(draft.textContent).toContain("Draft");
    expect(within(draft).queryByTestId("admin-journal-view-a-draft")).toBeNull();
  });

  it("says so when there are none, and offers a retry when the list fails", async () => {
    api.adminJournalArticles.mockResolvedValueOnce({ articles: [] });
    const first = render(<JournalTab />);
    await screen.findByTestId("admin-journal-empty");
    first.unmount();
    api.adminJournalArticles.mockRejectedValueOnce(new Error("boom"));
    render(<JournalTab />);
    await screen.findByTestId("admin-journal-retry");
    expect((screen.getByTestId("admin-journal-new") as HTMLButtonElement).disabled).toBe(true);
  });

  it("the switch publishes a draft by sending the whole article back", async () => {
    serve([DRAFT]);
    render(<JournalTab />);
    fireEvent.click(await screen.findByTestId("admin-journal-toggle-a-draft"));
    await waitFor(() => expect(api.adminSaveJournalArticle).toHaveBeenCalledTimes(1));
    expect(api.adminSaveJournalArticle).toHaveBeenCalledWith("a-draft", {
      tag: "Release", cat: "release", publishedAt: "2026-11-02", art: { kind: "motif", motif: "teachback" },
      title: "A draft", deck: "Explain it back.", body: [{ t: "p", text: "It is live." }], published: true,
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Published "A draft"'));
    await screen.findByTestId("admin-journal-view-a-draft");
  });

  it("a failed publish says so and leaves the draft a draft", async () => {
    api.adminJournalArticles.mockResolvedValue({ articles: [DRAFT] });
    api.adminSaveJournalArticle.mockRejectedValue(new Error("nope"));
    render(<JournalTab />);
    fireEvent.click(await screen.findByTestId("admin-journal-toggle-a-draft"));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(screen.getByTestId("admin-journal-row-a-draft").textContent).toContain("Draft");
  });

  it("delete takes a second click", async () => {
    serve([LIVE, DRAFT]);
    render(<JournalTab />);
    const del = await screen.findByTestId("admin-journal-delete-a-draft");
    fireEvent.click(del);
    expect(api.adminDeleteJournalArticle).not.toHaveBeenCalled();
    expect(del.textContent).toBe("Click again to delete");
    fireEvent.click(del);
    await waitFor(() => expect(api.adminDeleteJournalArticle).toHaveBeenCalledWith("a-draft"));
    await waitFor(() => expect(screen.queryByTestId("admin-journal-row-a-draft")).toBeNull());
    expect(screen.getByTestId("admin-journal-row-teachback-is-live")).toBeTruthy();
  });

  it("a new article: the link follows the title, problems are listed, then it saves as a draft", async () => {
    serve([LIVE]);
    render(<JournalTab />);
    fireEvent.click(await screen.findByTestId("admin-journal-new"));
    type("admin-journal-title", "Ten months since Civic Hacks");
    expect(input("admin-journal-slug").value).toBe("ten-months-since-civic-hacks");

    fireEvent.click(screen.getByTestId("admin-journal-save"));
    const problems = await screen.findByTestId("admin-journal-problems");
    expect(problems.textContent).toContain("The summary is empty.");
    expect(problems.textContent).toContain("Block 1 (paragraph): the text is empty.");
    expect(api.adminSaveJournalArticle).not.toHaveBeenCalled();

    type("admin-journal-deck", "The dashboard at five points.");
    type("admin-journal-block-1-text", "Sapling began on a weekend.");
    fireEvent.click(screen.getByTestId("admin-journal-add-img"));
    type("admin-journal-block-2-src", "/journal/dashboard-2026-02.webp");
    type("admin-journal-block-2-alt", "The first dashboard.");
    type("admin-journal-date", "2026-12-13");
    await waitFor(() => expect(screen.queryByTestId("admin-journal-problems")).toBeNull());
    fireEvent.click(screen.getByTestId("admin-journal-save"));

    await waitFor(() => expect(api.adminSaveJournalArticle).toHaveBeenCalledTimes(1));
    expect(api.adminSaveJournalArticle).toHaveBeenCalledWith("ten-months-since-civic-hacks", {
      tag: "Product", cat: "product", publishedAt: "2026-12-13", art: { kind: "motif", motif: "graph" },
      title: "Ten months since Civic Hacks", deck: "The dashboard at five points.",
      body: [
        { t: "p", text: "Sapling began on a weekend." },
        { t: "img", src: "/journal/dashboard-2026-02.webp", alt: "The first dashboard." },
      ],
      published: false,
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Saved "Ten months since Civic Hacks" as a draft'));
    await screen.findByTestId("admin-journal-row-ten-months-since-civic-hacks");
    expect(screen.queryByTestId("admin-journal-form")).toBeNull();
  });

  it("a new article cannot take a link that is in use", async () => {
    api.adminJournalArticles.mockResolvedValue({ articles: [LIVE] });
    render(<JournalTab />);
    fireEvent.click(await screen.findByTestId("admin-journal-new"));
    type("admin-journal-title", "Teachback is live");
    fireEvent.click(screen.getByTestId("admin-journal-save"));
    expect((await screen.findByTestId("admin-journal-problems")).textContent).toContain("An article already uses this link.");
    expect(api.adminSaveJournalArticle).not.toHaveBeenCalled();
  });

  it("pasted JSON fills the form; a bad paste says why and changes nothing", async () => {
    api.adminJournalArticles.mockResolvedValue({ articles: [] });
    render(<JournalTab />);
    fireEvent.click(await screen.findByTestId("admin-journal-new"));
    fireEvent.click(screen.getByTestId("admin-journal-import-toggle"));

    type("admin-journal-import-text", "{nope");
    fireEvent.click(screen.getByTestId("admin-journal-import-load"));
    expect(screen.getByTestId("admin-journal-import-error").textContent).toBe("That is not valid JSON.");
    expect(input("admin-journal-title").value).toBe("");

    const { slug: _s, published: _p, createdAt: _c, updatedAt: _u, ...bare } = LIVE;
    type("admin-journal-import-text", JSON.stringify({ ...bare, art: { kind: "photo", src: "/journal/cover.webp" } }));
    fireEvent.click(screen.getByTestId("admin-journal-import-load"));
    expect(input("admin-journal-title").value).toBe("Teach-back is live");
    expect(input("admin-journal-slug").value).toBe("teach-back-is-live");
    expect(input("admin-journal-art-src").value).toBe("/journal/cover.webp");
    expect(input("admin-journal-block-1-text").value).toBe("It is live.");
    expect(screen.queryByTestId("admin-journal-import")).toBeNull();
    expect(api.adminSaveJournalArticle).not.toHaveBeenCalled();
  });

  it("editing keeps the link fixed and saves the change", async () => {
    serve([LIVE]);
    render(<JournalTab />);
    fireEvent.click(await screen.findByTestId("admin-journal-edit-teachback-is-live"));
    expect(input("admin-journal-slug").readOnly).toBe(true);
    expect(screen.getByTestId("admin-journal-save").textContent).toBe("Save");
    type("admin-journal-title", "Teach-back is here");
    expect(input("admin-journal-slug").value).toBe("teachback-is-live");
    fireEvent.click(screen.getByTestId("admin-journal-save"));
    await waitFor(() => expect(api.adminSaveJournalArticle).toHaveBeenCalledTimes(1));
    const [slug, body] = api.adminSaveJournalArticle.mock.calls[0];
    expect(slug).toBe("teachback-is-live");
    expect(body.title).toBe("Teach-back is here");
    expect(body.published).toBe(true);
    await waitFor(() => expect(screen.getByTestId("admin-journal-row-teachback-is-live").textContent).toContain("Teach-back is here"));
  });

  it("cancel with unsaved changes takes a second click", async () => {
    api.adminJournalArticles.mockResolvedValue({ articles: [LIVE] });
    render(<JournalTab />);
    fireEvent.click(await screen.findByTestId("admin-journal-new"));
    type("admin-journal-title", "Half written");
    const cancel = screen.getByTestId("admin-journal-cancel");
    fireEvent.click(cancel);
    expect(screen.getByTestId("admin-journal-form")).toBeTruthy();
    expect(cancel.textContent).toBe("Click again to discard");
    fireEvent.click(cancel);
    await waitFor(() => expect(screen.queryByTestId("admin-journal-form")).toBeNull());
  });
});
