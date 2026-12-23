/** The Claude connection client (Trov #168, #169): each call's path, method and body, per the shared contract. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  decideConsentRequest,
  disconnectMcp,
  getConsentRequest,
  getMcpConnection,
  keepNote,
  safeRedirect,
  updateMcpConnection,
} from "./mcpApi";

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockImplementation(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

function lastCall() {
  const [url, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit];
  return { url, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : undefined, init };
}

describe("mcpApi", () => {
  it("reads the connection with the session cookie and without the browser's cached copy", async () => {
    await getMcpConnection();
    const { url, method, init } = lastCall();
    expect(url).toBe("/api/mcp/connection");
    expect(method).toBe("GET");
    expect(init.credentials).toBe("include");
    expect(init.cache).toBe("no-cache");
  });

  it("patches only what changed: one scope, or the course list", async () => {
    await updateMcpConnection({ scopes: { files: false } });
    expect(lastCall()).toMatchObject({ url: "/api/mcp/connection", method: "PATCH", body: { scopes: { files: false } } });
    await updateMcpConnection({ course_ids: null });
    expect(lastCall().body).toEqual({ course_ids: null });
    await updateMcpConnection({ course_ids: ["c1", "c2"] });
    expect(lastCall().body).toEqual({ course_ids: ["c1", "c2"] });
  });

  it("disconnects with DELETE", async () => {
    await disconnectMcp();
    expect(lastCall()).toMatchObject({ url: "/api/mcp/connection", method: "DELETE" });
  });

  it("reads and decides a consent request, escaping its id", async () => {
    await getConsentRequest("a/b c");
    expect(lastCall()).toMatchObject({ url: "/api/mcp/oauth/request/a%2Fb%20c", method: "GET" });
    await decideConsentRequest("req1", true);
    expect(lastCall()).toMatchObject({ url: "/api/mcp/oauth/request/req1/decision", method: "POST", body: { allow: true } });
    await decideConsentRequest("req1", false);
    expect(lastCall().body).toEqual({ allow: false });
  });

  it("keeps a note with review_state kept on the notes PATCH", async () => {
    await keepNote("n1", "u1");
    expect(lastCall()).toMatchObject({ url: "/api/notes/n1", method: "PATCH", body: { user_id: "u1", review_state: "kept" } });
  });

  it("throws the status on a failed call, so callers can tell 404 from the rest", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ detail: "Not Found" }), { status: 404 }));
    await expect(getMcpConnection()).rejects.toMatchObject({ status: 404 });
  });
});

describe("safeRedirect", () => {
  it("follows only absolute http(s) URLs", () => {
    expect(safeRedirect("https://claude.ai/api/mcp/auth_callback?code=x&state=y")).toBe(
      "https://claude.ai/api/mcp/auth_callback?code=x&state=y",
    );
    expect(safeRedirect("http://localhost:6274/callback")).toBe("http://localhost:6274/callback");
    expect(safeRedirect("javascript:alert(1)")).toBeNull();
    expect(safeRedirect("/settings")).toBeNull();
    expect(safeRedirect("")).toBeNull();
    expect(safeRedirect(undefined)).toBeNull();
  });
});
