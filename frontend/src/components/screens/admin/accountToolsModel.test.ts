import { describe, expect, it } from "vitest";
import type { AdminAccountSummary, AdminAccountsMeta, AdminUserListItem } from "@/lib/types";
import {
  accountHandles, canConfirmReview, copyOutcome, isCopyBlocked, keepOrFirst, metaView, outcomeToast, seedOutcome,
  seedSources, wipeOutcome, type ReviewData, type ReviewState,
} from "./accountToolsModel";

const USER: AdminUserListItem = {
  id: "u-ada", name: "Ada Lovelace", email: "Ada@bu.edu", is_approved: true,
  last_sign_in_at: null, created_at: "2026-10-01T00:00:00Z", roles: [],
};

const summary = (exists: boolean): AdminAccountSummary => ({
  exists, courses: [], counts: {}, total_xp: 0, empty: true,
});

const copyReview = (source: boolean, destination: boolean): ReviewState => ({
  status: "ready",
  data: {
    kind: "copy",
    preview: {
      direction: "push",
      source: { env: "staging", summary: summary(source) },
      destination: { env: "production", summary: summary(destination) },
    },
  },
});

const META: AdminAccountsMeta = {
  env: "staging",
  majors: [
    { key: "cs", label: "Computer Science", courses: [] },
    { key: "biology", label: "Biology", courses: [] },
  ],
  sync: { configured: true, peer_env: "production" },
} as AdminAccountsMeta;

describe("accountHandles", () => {
  it("confirms by the trimmed email and names by name", () => {
    expect(accountHandles({ ...USER, email: "  Ada@bu.edu " })).toEqual({
      target: "Ada@bu.edu", targetIsEmail: true, who: "Ada Lovelace", unreadable: false,
    });
  });

  it("falls back to the user id for a null or blank email", () => {
    expect(accountHandles({ ...USER, email: null })).toEqual({
      target: "u-ada", targetIsEmail: false, who: "Ada Lovelace", unreadable: false,
    });
    expect(accountHandles({ ...USER, email: "   " })).toEqual({
      target: "u-ada", targetIsEmail: false, who: "Ada Lovelace", unreadable: false,
    });
  });

  it("names by email, else 'Unreadable record', when the name is empty", () => {
    expect(accountHandles({ ...USER, name: "" }).who).toBe("Ada@bu.edu");
    expect(accountHandles({ ...USER, name: "", email: null })).toMatchObject({ who: "Unreadable record", unreadable: true });
    expect(accountHandles({ ...USER, name: "", email: "  " })).toMatchObject({ who: "Unreadable record", unreadable: true });
    // The list's own flag wins even when a (stale) name came through.
    expect(accountHandles({ ...USER, undecryptable: true }).unreadable).toBe(true);
  });
});

describe("isCopyBlocked", () => {
  it("is false without a loaded review", () => {
    expect(isCopyBlocked(null)).toBe(false);
    expect(isCopyBlocked({ status: "loading" })).toBe(false);
    expect(isCopyBlocked({ status: "error", message: "x" })).toBe(false);
  });

  it("is false for a local review, even of a missing account", () => {
    expect(isCopyBlocked({ status: "ready", data: { kind: "local", summary: summary(false) } })).toBe(false);
  });

  it("blocks a copy when either side's account is missing", () => {
    expect(isCopyBlocked(copyReview(true, true))).toBe(false);
    expect(isCopyBlocked(copyReview(false, true))).toBe(true);
    expect(isCopyBlocked(copyReview(true, false))).toBe(true);
    expect(isCopyBlocked(copyReview(false, false))).toBe(true);
  });
});

describe("metaView", () => {
  it("is empty before meta loads", () => {
    expect(metaView(null, "cs")).toEqual({ selectedSource: null, peer: null, env: "" });
  });

  it("selects the source by key, with the peer and env", () => {
    expect(metaView(META, "biology")).toEqual({
      selectedSource: { ...META.majors[1], kind: "major" }, peer: "production", env: "staging",
    });
  });

  it("has no selected source for an unknown key, and a null peer when unreachable", () => {
    const unreachable = { ...META, sync: { configured: true, peer_env: null } };
    expect(metaView(unreachable, "")).toEqual({ selectedSource: null, peer: null, env: "staging" });
  });
});

describe("seedSources", () => {
  it("reads an older backend's majors as major sources", () => {
    expect(seedSources(META).map((s) => [s.key, s.kind])).toEqual([["cs", "major"], ["biology", "major"]]);
    expect(seedSources(null)).toEqual([]);
  });

  it("prefers a current backend's sources, without the local demo", () => {
    const meta = {
      ...META,
      sources: [
        { key: "cs", kind: "major" as const, label: "Computer Science", courses: [], blurb: "CS.", contents: { concepts: 3 } },
        { key: "local_demo", kind: "demo" as const, label: "Sapling demo", courses: [], local_only: true },
      ],
    };
    expect(seedSources(meta)).toEqual([meta.sources[0]]);
  });

  it("keeps the chosen source when it is still offered, else picks the first", () => {
    expect(keepOrFirst(META, "biology")).toBe("biology");
    expect(keepOrFirst(META, "gone")).toBe("cs");
    expect(keepOrFirst(META, "")).toBe("cs");
    expect(keepOrFirst({ ...META, majors: [] }, "cs")).toBe("");
  });
});

describe("outcomes", () => {
  it("say a seed's added and replaced counts in seedSummary's words", () => {
    const o = seedOutcome("Ada", "Biology", { created: { notes: 8, xp_events: 3 }, wiped: { notes: 2 } });
    expect(o.kind === "success" && o.sections.map((s) => s.label)).toEqual(["Added", "Replaced"]);
    expect(o.kind === "success" && outcomeToast(o)).toBe("Biology is on Ada's account: added 8 items, replaced 2 items.");
    const w = wipeOutcome("Ada", { notes: 1 });
    expect(w.kind === "success" && outcomeToast(w)).toBe("Ada's study data is wiped: removed 1 item.");
    const c = copyOutcome("Ada", "pull", "production", { notes: 2, sessions: 1 });
    expect(c.kind === "success" && outcomeToast(c)).toBe("Copied Ada from production: copied 3 items.");
  });
});

describe("canConfirmReview", () => {
  const ready: ReviewData = { kind: "local", summary: summary(true) };
  const ok = { ready, armed: true, busy: false, blocked: false, meta: META };

  it("allows a loaded, armed, unblocked review with nothing running", () => {
    expect(canConfirmReview(ok)).toBe(true);
  });

  it.each([
    ["no loaded review", { ready: null }],
    ["handle not typed", { armed: false }],
    ["an action running", { busy: true }],
    ["a blocked copy", { blocked: true }],
    ["no meta", { meta: null }],
  ])("refuses with %s", (_why, override) => {
    expect(canConfirmReview({ ...ok, ...override })).toBe(false);
  });
});
