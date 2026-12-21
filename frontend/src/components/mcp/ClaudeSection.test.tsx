// @vitest-environment jsdom
/** Settings > Connected accounts, Claude (Trov #168): every state of the section and its writes. */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApiError } from "@/lib/apiError";
import type { McpConnectionState } from "@/lib/mcpApi";

const toast = vi.hoisted(() => ({
  show: vi.fn(), dismiss: vi.fn(), success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn(),
}));
const flags = vi.hoisted(() => ({ value: { mcp_connect: "on" } as Record<string, string> }));
vi.mock("@/components/ToastProvider", () => ({ useToast: () => toast }));
vi.mock("@/context/FlagsContext", () => ({ useFlag: (key: string) => flags.value[key] ?? "off" }));
vi.mock("@/lib/api", () => ({ getCourses: vi.fn() }));
vi.mock("@/lib/mcpApi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/mcpApi")>()),
  getMcpConnection: vi.fn(),
  updateMcpConnection: vi.fn(),
  disconnectMcp: vi.fn(),
}));

import { ClaudeSection } from "./ClaudeSection";
import { getCourses } from "@/lib/api";
import { disconnectMcp, getMcpConnection, updateMcpConnection } from "@/lib/mcpApi";

const SERVER_URL = "https://api.saplinglearn.com/mcp";
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();

function notConnected(): McpConnectionState {
  return {
    connected: false,
    server_url: SERVER_URL,
    connection: null,
    activity: [],
    week_counts: { notes: 0, files: 0, deadlines: 0, bug_reports: 0 },
  };
}

function connected(over: Partial<McpConnectionState["connection"] & object> = {}): McpConnectionState {
  return {
    connected: true,
    server_url: SERVER_URL,
    connection: {
      id: "conn1",
      client_name: "Claude",
      created_at: minutesAgo(60 * 24 * 3),
      last_used_at: minutesAgo(4),
      scopes: { notes: true, files: true, deadlines: true, bugs: true },
      course_ids: null,
      ...over,
    },
    activity: [
      { kind: "note", title: "Dynamic programming recap", course_code: "CS 330", created_at: minutesAgo(4), href: "/notetaker?note=n1" },
      { kind: "bug_report", title: "quiz will not start after an upload", course_code: null, created_at: minutesAgo(90), href: null },
    ],
    week_counts: { notes: 3, files: 1, deadlines: 0, bug_reports: 1 },
  };
}

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  flags.value = { mcp_connect: "on" };
  window.localStorage.clear();
  vi.mocked(getCourses).mockResolvedValue({
    courses: [
      { course_id: "c1", course_code: "CS 330", course_name: "Algorithms", nickname: null } as never,
      { course_id: "c2", course_code: "CS 237", course_name: "Probability", nickname: null } as never,
    ],
  });
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("ClaudeSection", () => {
  it("renders nothing while the flag is off, and makes no request", () => {
    flags.value = {};
    const { container } = render(<ClaudeSection userId="u1" />);
    expect(container).toBeEmptyDOMElement();
    expect(getMcpConnection).not.toHaveBeenCalled();
  });

  it("shows a loading card until the connection is read", async () => {
    const d = deferred<McpConnectionState>();
    vi.mocked(getMcpConnection).mockReturnValue(d.promise);
    render(<ClaudeSection userId="u1" />);
    expect(screen.getByTestId("mcp-loading")).toHaveTextContent("Checking your Claude connection");
    await act(async () => d.resolve(notConnected()));
    expect(screen.queryByTestId("mcp-loading")).toBeNull();
  });

  it("says when the read failed and tries again on request", async () => {
    vi.mocked(getMcpConnection).mockRejectedValueOnce(new ApiError("boom", 500)).mockResolvedValueOnce(notConnected());
    render(<ClaudeSection userId="u1" />);
    expect(await screen.findByTestId("mcp-error")).toHaveTextContent("Couldn't load your Claude connection.");
    fireEvent.click(screen.getByTestId("mcp-retry"));
    expect(await screen.findByTestId("mcp-card")).toBeInTheDocument();
  });

  it("hides itself when the backend has no Claude routes (404)", async () => {
    vi.mocked(getMcpConnection).mockRejectedValue(new ApiError("Not Found", 404));
    const { container } = render(<ClaudeSection userId="u1" />);
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it("not connected: the pitch, the three abilities, the server URL, and Connect copies it and shows the steps", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    vi.mocked(getMcpConnection).mockResolvedValue(notConnected());
    render(<ClaudeSection userId="u1" />);
    const card = await screen.findByTestId("mcp-card");
    expect(within(card).getByRole("heading", { name: "Study with Claude, keep it all in Sapling" })).toBeInTheDocument();
    expect(card).toHaveTextContent("Saves notes and files to the right course");
    expect(card).toHaveTextContent("Adds your deadlines");
    expect(card).toHaveTextContent("Reports bugs for you");
    expect(card).toHaveTextContent("Claude never answers quizzes for you, changes grades or deletes anything.");
    expect(screen.getByTestId("mcp-server-url")).toHaveTextContent(SERVER_URL);
    expect(screen.getByRole("img", { name: "Example: saving a note from Claude" })).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("mcp-copy-url"));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(SERVER_URL));
    expect(screen.getByTestId("mcp-copy-url")).toHaveTextContent("Copied");
    expect(screen.queryByTestId("mcp-connect-steps")).toBeNull();

    fireEvent.click(screen.getByTestId("mcp-connect"));
    expect(await screen.findByTestId("mcp-connect-steps")).toHaveTextContent("Add custom connector");
    expect(writeText).toHaveBeenCalledTimes(2);
  });

  it("collapses to its header, remembers it per student, and the header's Connect opens it again", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    vi.mocked(getMcpConnection).mockResolvedValue(notConnected());
    const first = render(<ClaudeSection userId="u1" />);
    const toggle = await screen.findByTestId("mcp-collapse");
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(toggle).toHaveAttribute("aria-controls", "mcp-card-body");
    expect(screen.getByTestId("mcp-card-body")).toBeVisible();
    expect(screen.queryByTestId("mcp-connect-collapsed")).toBeNull();

    fireEvent.click(toggle);
    expect(screen.getByTestId("mcp-collapse")).toHaveTextContent("Expand");
    expect(screen.getByTestId("mcp-collapse")).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByTestId("mcp-card-body")).not.toBeVisible();
    expect(screen.getByTestId("mcp-card")).toHaveTextContent("Not connected");

    // Remembered: a revisit starts collapsed.
    first.unmount();
    render(<ClaudeSection userId="u1" />);
    const connect = await screen.findByTestId("mcp-connect-collapsed");
    expect(screen.getByTestId("mcp-card-body")).not.toBeVisible();

    // The header's Connect opens the card, shows the steps and hands focus on.
    fireEvent.click(connect);
    expect(screen.getByTestId("mcp-card-body")).toBeVisible();
    expect(await screen.findByTestId("mcp-connect-steps")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("mcp-connect")).toHaveFocus());
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(SERVER_URL));
  });

  it("connected: collapsing hides the switches but keeps Recent activity", async () => {
    vi.mocked(getMcpConnection).mockResolvedValue(connected());
    render(<ClaudeSection userId="u1" />);
    fireEvent.click(await screen.findByTestId("mcp-collapse"));
    expect(screen.getByTestId("mcp-card-body")).not.toBeVisible();
    expect(screen.getByTestId("mcp-disconnect")).toBeVisible();
    expect(screen.getByTestId("mcp-activity")).toBeVisible();
    expect(window.localStorage.getItem("sapling.connections.open:u1:claude:connected")).toBe("0");
    expect(window.localStorage.getItem("sapling.connections.open:u1:claude:not_connected")).toBeNull();
  });

  it("re-reads when the student comes back to the tab, and turns to Connected", async () => {
    vi.mocked(getMcpConnection).mockResolvedValueOnce(notConnected()).mockResolvedValueOnce(connected());
    render(<ClaudeSection userId="u1" />);
    await screen.findByTestId("mcp-card");
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(await screen.findByTestId("mcp-connected")).toBeInTheDocument();
  });

  it("connected: the summary, a switch per ability, the courses row and recent activity", async () => {
    vi.mocked(getMcpConnection).mockResolvedValue(connected());
    render(<ClaudeSection userId="u1" />);
    expect(await screen.findByTestId("mcp-summary")).toHaveTextContent(/^Since .* · Last used 4 min ago · All courses$/);
    for (const key of ["notes", "files", "deadlines", "bugs"]) {
      expect(screen.getByTestId(`mcp-scope-${key}`)).toHaveAttribute("aria-checked", "true");
    }
    expect(screen.getByRole("switch", { name: "Upload files" })).toBeInTheDocument();
    expect(screen.getByText("Always on")).toBeInTheDocument();
    expect(screen.getByText("All courses, including ones you add later")).toBeInTheDocument();
    expect(screen.getByTestId("mcp-week-counts")).toHaveTextContent("This week: 3 notes, 1 file, 1 bug report");
    expect(screen.getByTestId("mcp-activity-row-0")).toHaveTextContent("Saved Dynamic programming recap");
    expect(screen.getByTestId("mcp-activity-row-0")).toHaveTextContent("CS 330 · 4 min ago");
    expect(screen.getByTestId("mcp-activity-open-0")).toHaveAttribute("href", "/notetaker?note=n1");
    expect(screen.getByTestId("mcp-activity-row-1")).toHaveTextContent("Reported: quiz will not start after an upload");
    expect(screen.queryByTestId("mcp-activity-open-1")).toBeNull(); // no href, no Open
    // An old connection gets no banner.
    expect(screen.queryByTestId("mcp-connected-banner")).toBeNull();
  });

  it("connected with nothing yet: an empty activity line", async () => {
    vi.mocked(getMcpConnection).mockResolvedValue({ ...connected(), activity: [], week_counts: { notes: 0, files: 0, deadlines: 0, bug_reports: 0 } });
    render(<ClaudeSection userId="u1" />);
    expect(await screen.findByTestId("mcp-activity-empty")).toHaveTextContent("Nothing from Claude yet.");
    expect(screen.getByTestId("mcp-week-counts")).toHaveTextContent("This week: nothing yet");
  });

  it("shows the success banner once, on the first visit after connecting", async () => {
    vi.mocked(getMcpConnection).mockResolvedValue(connected({ created_at: minutesAgo(2) }));
    const first = render(<ClaudeSection userId="u1" />);
    expect(await screen.findByTestId("mcp-connected-banner")).toHaveTextContent("Claude is connected.");
    first.unmount();
    render(<ClaudeSection userId="u1" />);
    await screen.findByTestId("mcp-connected");
    expect(screen.queryByTestId("mcp-connected-banner")).toBeNull();
  });

  it("flips a switch at once and keeps the server's answer", async () => {
    vi.mocked(getMcpConnection).mockResolvedValue(connected());
    const d = deferred<McpConnectionState>();
    vi.mocked(updateMcpConnection).mockReturnValue(d.promise);
    render(<ClaudeSection userId="u1" />);
    const files = await screen.findByTestId("mcp-scope-files");
    fireEvent.click(files);
    expect(files).toHaveAttribute("aria-checked", "false"); // optimistic
    expect(updateMcpConnection).toHaveBeenCalledWith({ scopes: { files: false } });
    await act(async () => d.resolve(connected({ scopes: { notes: true, files: false, deadlines: true, bugs: true } })));
    expect(screen.getByTestId("mcp-scope-files")).toHaveAttribute("aria-checked", "false");
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("rolls a switch back and says so when its write fails", async () => {
    vi.mocked(getMcpConnection).mockResolvedValue(connected());
    const d = deferred<McpConnectionState>();
    vi.mocked(updateMcpConnection).mockReturnValue(d.promise);
    render(<ClaudeSection userId="u1" />);
    const deadlines = await screen.findByTestId("mcp-scope-deadlines");
    fireEvent.click(deadlines);
    expect(deadlines).toHaveAttribute("aria-checked", "false");
    await act(async () => d.reject(new ApiError("down", 503)));
    expect(screen.getByTestId("mcp-scope-deadlines")).toHaveAttribute("aria-checked", "true");
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("Couldn't save that change"));
  });

  it("a failed write rolls back only its own switch", async () => {
    vi.mocked(getMcpConnection).mockResolvedValue(connected());
    const notes = deferred<McpConnectionState>();
    const bugs = deferred<McpConnectionState>();
    vi.mocked(updateMcpConnection).mockReturnValueOnce(notes.promise).mockReturnValueOnce(bugs.promise);
    render(<ClaudeSection userId="u1" />);
    fireEvent.click(await screen.findByTestId("mcp-scope-notes"));
    fireEvent.click(screen.getByTestId("mcp-scope-bugs"));
    await act(async () => notes.reject(new ApiError("down", 503)));
    expect(screen.getByTestId("mcp-scope-notes")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("mcp-scope-bugs")).toHaveAttribute("aria-checked", "false"); // still in flight
    await act(async () => bugs.resolve(connected({ scopes: { notes: true, files: true, deadlines: true, bugs: false } })));
    expect(screen.getByTestId("mcp-scope-bugs")).toHaveAttribute("aria-checked", "false");
  });

  it("a switch on a connection that is gone (404) says so and shows Connect again", async () => {
    vi.mocked(getMcpConnection).mockResolvedValueOnce(connected()).mockResolvedValue(notConnected());
    vi.mocked(updateMcpConnection).mockRejectedValue(new ApiError("Claude is not connected.", 404));
    render(<ClaudeSection userId="u1" />);
    fireEvent.click(await screen.findByTestId("mcp-scope-files"));
    expect(await screen.findByTestId("mcp-card")).toBeInTheDocument();
    expect(toast.error).toHaveBeenCalledWith("Claude isn't connected anymore. Connect it again to change this.");
  });

  it("a course the backend refuses (422) shows its reason and keeps the picker open", async () => {
    vi.mocked(getMcpConnection).mockResolvedValue(connected());
    vi.mocked(updateMcpConnection).mockRejectedValue(
      new ApiError(JSON.stringify({ detail: "Pick only courses you are enrolled in." }), 422, { body: { detail: "Pick only courses you are enrolled in." } }),
    );
    render(<ClaudeSection userId="u1" />);
    fireEvent.click(await screen.findByTestId("mcp-choose-courses"));
    fireEvent.click(await screen.findByTestId("mcp-courses-some"));
    fireEvent.click(await screen.findByTestId("mcp-courses-pick-c1"));
    fireEvent.click(screen.getByTestId("mcp-courses-save"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("Couldn't save your courses")));
    expect(screen.getByTestId("mcp-courses-dialog")).toBeInTheDocument();
  });

  it("picks courses and saves the list", async () => {
    vi.mocked(getMcpConnection).mockResolvedValue(connected());
    vi.mocked(updateMcpConnection).mockResolvedValue(connected({ course_ids: ["c1"] }));
    render(<ClaudeSection userId="u1" />);
    fireEvent.click(await screen.findByTestId("mcp-choose-courses"));
    const dialog = await screen.findByTestId("mcp-courses-dialog");
    fireEvent.click(within(dialog).getByTestId("mcp-courses-some"));
    expect(within(dialog).getByTestId("mcp-courses-save")).toBeDisabled(); // none picked yet
    fireEvent.click(await within(dialog).findByTestId("mcp-courses-pick-c1"));
    fireEvent.click(within(dialog).getByTestId("mcp-courses-save"));
    await waitFor(() => expect(updateMcpConnection).toHaveBeenCalledWith({ course_ids: ["c1"] }));
    await waitFor(() => expect(screen.queryByTestId("mcp-courses-dialog")).toBeNull());
    expect(screen.getByText("Only CS 330")).toBeInTheDocument();
    expect(screen.getByTestId("mcp-summary")).toHaveTextContent("1 course");
  });

  it("disconnects only after the confirm dialog, then offers Connect again", async () => {
    vi.mocked(getMcpConnection).mockResolvedValueOnce(connected()).mockResolvedValue(notConnected());
    vi.mocked(disconnectMcp).mockResolvedValue({ ok: true });
    render(<ClaudeSection userId="u1" />);
    fireEvent.click(await screen.findByTestId("mcp-disconnect"));
    const dialog = await screen.findByTestId("mcp-disconnect-dialog");
    expect(dialog).toHaveTextContent("What it saved stays in Sapling");
    fireEvent.click(within(dialog).getByTestId("mcp-disconnect-cancel"));
    expect(disconnectMcp).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("mcp-disconnect"));
    fireEvent.click(await screen.findByTestId("mcp-disconnect-confirm"));
    expect(await screen.findByTestId("mcp-card")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("mcp-connect")).toHaveFocus());
    expect(disconnectMcp).toHaveBeenCalledTimes(1);
    expect(toast.info).toHaveBeenCalledWith("Claude disconnected.");
  });

  it("keeps the dialog open with the reason when Disconnect fails", async () => {
    vi.mocked(getMcpConnection).mockResolvedValue(connected());
    vi.mocked(disconnectMcp).mockRejectedValue(new ApiError("down", 503));
    render(<ClaudeSection userId="u1" />);
    fireEvent.click(await screen.findByTestId("mcp-disconnect"));
    fireEvent.click(await screen.findByTestId("mcp-disconnect-confirm"));
    expect(await screen.findByTestId("mcp-disconnect-error")).toHaveTextContent("Couldn't disconnect");
    expect(screen.getByTestId("mcp-connected")).toBeInTheDocument();
  });
});
