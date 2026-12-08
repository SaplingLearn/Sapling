import { describe, expect, it } from "vitest";
import { NAV_SECTIONS } from "./navFeatures";
import { SCREEN_PREFETCH, reads } from "./screenReads";
import { ruleFor } from "./readCacheRules";

const NAV_HREFS = NAV_SECTIONS.flatMap((s) => s.items.map((i) => i.href));

describe("screen reads", () => {
  it("prefetches only for nav destinations", () => {
    for (const href of Object.keys(SCREEN_PREFETCH)) expect(NAV_HREFS).toContain(href);
  });

  it("every key is a GET path under /api/, distinct per spec", () => {
    const specs = Object.values(SCREEN_PREFETCH).flatMap((p) => p("u1", "Fall 2026"));
    for (const spec of specs) expect(spec.key).toMatch(/^\/api\//);
    // The same read asked for twice is the same key (so it is one cache entry).
    expect(reads.graph("u1", "").key).toBe(reads.graph("u1", "").key);
    expect(reads.graph("u1", "Fall 2026").key).not.toBe(reads.graph("u1", "").key);
  });

  it("a write a screen makes drops that screen's own reads", () => {
    const keys = (href: string) => SCREEN_PREFETCH[href]("u1", "").map((s) => s.key);
    const drops = (method: string, url: string) => {
      const d = ruleFor(method, url)?.drops;
      return (key: string) =>
        d === "all" || !!d?.some((m) => (typeof m === "string" ? key.startsWith(m) : m.test(key)));
    };
    expect(keys("/library").filter(drops("DELETE", "/api/documents/doc/d1"))).toContain("/api/documents/user/u1");
    expect(keys("/dashboard").filter(drops("POST", "/api/quiz/submit"))).toContain("/api/graph/u1");
    expect(keys("/calendar").filter(drops("PATCH", "/api/calendar/assignments/a1"))).toContain("/api/calendar/all/u1");
    expect(keys("/notetaker").filter(drops("PATCH", "/api/notes/n1"))).toContain("/api/notes/user/u1");
    expect(keys("/achievements").filter(drops("POST", "/api/quiz/submit"))).toContain("/api/profile/u1/achievements");
  });
});
