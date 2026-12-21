/**
 * Admin → Journal, the editor's model: a draft to and from an article, what a
 * save would be refused for, links from titles, and the JSON import.
 */
import { describe, expect, it } from "vitest";

import type { AdminJournalArticle } from "@/lib/api";
import { parseArticle } from "@/lib/journal/validate";

import { draftOf, importDraft, listItems, newBlock, newDraft, problems, slugify, toWrite } from "./journalDraft";

const ARTICLE: AdminJournalArticle = {
  slug: "ten-months-since-civic-hacks",
  tag: "Product",
  cat: "product",
  publishedAt: "2026-12-13",
  art: { kind: "photo", src: "/journal/ten-months-hero.webp" },
  title: "Ten months since Civic Hacks",
  deck: "The dashboard at five points since February.",
  body: [
    { t: "p", text: "Sapling began on a weekend." },
    { t: "h2", text: "February" },
    { t: "img", src: "/journal/dashboard-2026-02.webp", alt: "The first dashboard.", caption: "February 2026." },
    { t: "img", src: "/journal/dashboard-2026-04.webp", alt: "The April dashboard." },
    { t: "ul", items: ["48 commits then", "5,600 now"] },
  ],
  published: true,
  createdAt: "2026-12-13T08:00:00+00:00",
  updatedAt: "2026-12-13T09:00:00+00:00",
};

const { slug: _slug, createdAt: _c, updatedAt: _u, ...WRITE } = ARTICLE;

describe("draftOf / toWrite", () => {
  it("round-trips an article, every block kind and an unset caption included", () => {
    const draft = draftOf(ARTICLE);
    expect(problems(draft)).toEqual([]);
    expect(toWrite(draft)).toEqual(WRITE);
  });

  it("round-trips drawn art, with and without a style", () => {
    const plain = { ...ARTICLE, art: { kind: "motif", motif: "graph" } } as AdminJournalArticle;
    const styled = { ...ARTICLE, art: { kind: "motif", motif: "loop", style: "ink" } } as AdminJournalArticle;
    expect(toWrite(draftOf(plain)).art).toEqual({ kind: "motif", motif: "graph" });
    expect(toWrite(draftOf(styled)).art).toEqual({ kind: "motif", motif: "loop", style: "ink" });
  });

  it("writes what the public validator accepts", () => {
    expect(parseArticle({ ...toWrite(draftOf(ARTICLE)), slug: ARTICLE.slug })).not.toBeNull();
  });

  it("trims text and drops a list's empty lines", () => {
    const draft = { ...newDraft("2026-12-13"), slug: "a", title: "  A  ", deck: " d ", blocks: [
      newBlock("p", { text: "  hello  " }), newBlock("ul", { text: "one\n\n  two  \n" }),
    ] };
    const out = toWrite(draft);
    expect(out.title).toBe("A");
    expect(out.deck).toBe("d");
    expect(out.body).toEqual([{ t: "p", text: "hello" }, { t: "ul", items: ["one", "two"] }]);
  });
});

describe("problems", () => {
  const good = () => draftOf(ARTICLE);

  it("a new, empty draft says what is missing", () => {
    const found = problems(newDraft("2026-12-13"));
    expect(found).toContain("The title is empty.");
    expect(found).toContain("The link is empty.");
    expect(found).toContain("The summary is empty.");
    expect(found).toContain("Block 1 (paragraph): the text is empty.");
  });

  it.each([
    ["a link with capitals", { slug: "Ten-Months" }, "The link is lowercase words joined by hyphens (ten-months-in)."],
    ["a link with a trailing hyphen", { slug: "ten-" }, "The link is lowercase words joined by hyphens (ten-months-in)."],
    ["a date that is not a day", { publishedAt: "2026-02-30" }, "The date is not a real day."],
    ["an external cover image", { artSrc: "https://x.test/a.png" }, 'The cover image must be a site path that starts with "/".'],
    ["a protocol-relative cover image", { artSrc: "//x.test/a.png" }, 'The cover image must be a site path that starts with "/".'],
    ["no cover image path", { artSrc: " " }, "The cover image path is empty."],
    ["a title over the limit", { title: "x".repeat(201) }, "The title is over 200 characters."],
  ])("refuses %s", (_, change, message) => {
    expect(problems({ ...good(), ...change })).toEqual([message]);
  });

  it("names the block an image problem is in", () => {
    const draft = good();
    draft.blocks[2] = { ...draft.blocks[2], src: "https://x.test/a.png", alt: " " };
    expect(problems(draft)).toEqual([
      'Block 3 (image): the image path must be a site path that starts with "/".',
      "Block 3 (image): the alt text is empty.",
    ]);
  });

  it("refuses a list with no items", () => {
    const draft = good();
    draft.blocks[4] = { ...draft.blocks[4], text: " \n " };
    expect(problems(draft)).toEqual(["Block 5 (list): the list has no items."]);
  });

  it("an article with no body is allowed, as the backend allows it", () => {
    expect(problems({ ...good(), blocks: [] })).toEqual([]);
  });
});

describe("slugify", () => {
  it.each([
    ["Ten months since Civic Hacks", "ten-months-since-civic-hacks"],
    ["  What’s new: v3!  ", "what-s-new-v3"],
    ["Café — déjà vu", "cafe-deja-vu"],
    ["---", ""],
  ])("%s -> %s", (title, slug) => {
    expect(slugify(title)).toBe(slug);
  });

  it("stays inside the link limit without a trailing hyphen", () => {
    const slug = slugify(`${"word ".repeat(40)}`);
    expect(slug.length).toBeLessThanOrEqual(120);
    expect(slug.endsWith("-")).toBe(false);
  });
});

describe("listItems", () => {
  it("is the non-empty lines, trimmed", () => {
    expect(listItems(" a \n\n b\n")).toEqual(["a", "b"]);
  });
});

describe("importDraft", () => {
  const json = JSON.stringify(ARTICLE);

  it("loads an article in the wire shape", () => {
    const out = importDraft(json);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.draft.slug).toBe(ARTICLE.slug);
    expect(problems(out.draft)).toEqual([]);
    expect(toWrite(out.draft)).toEqual(WRITE);
  });

  it("loads one wrapped as {article}", () => {
    const out = importDraft(JSON.stringify({ article: ARTICLE }));
    expect(out.ok && out.draft.title).toBe(ARTICLE.title);
  });

  it("makes a missing link from the title, and defaults to a draft", () => {
    const { slug: _s, published: _p, ...bare } = ARTICLE;
    const out = importDraft(JSON.stringify(bare));
    expect(out.ok && out.draft.slug).toBe("ten-months-since-civic-hacks");
    expect(out.ok && out.draft.published).toBe(false);
  });

  it("keeps what is there when fields are missing, and the form says what to fix", () => {
    const out = importDraft('{"title": "Half an article"}');
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.draft.title).toBe("Half an article");
    expect(out.draft.cat).toBe("product");
    expect(problems(out.draft)).toEqual(["The tag is empty.", "The summary is empty."]);
  });

  it.each([
    ["text that is not JSON", "{title:", "That is not valid JSON."],
    ["a list", "[1, 2]", "Paste one article as a JSON object."],
    ["a body that is not a list", '{"body": "words"}', "The body must be a list of blocks."],
    ["a block that is not an object", '{"body": ["words"]}', "Block 1 is not an object."],
    ["a block type it has no fields for", '{"body": [{"t": "p", "text": "a"}, {"t": "quote", "text": "b"}]}',
      'Block 2 has a type this editor does not know ("quote").'],
  ])("refuses %s", (_, text, error) => {
    expect(importDraft(text)).toEqual({ ok: false, error });
  });
});
