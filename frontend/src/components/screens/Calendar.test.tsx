// @vitest-environment jsdom
/**
 * Component tests for the Calendar screen: the host around the calendar's
 * page (calendar/v2/CalendarV2.tsx, tested on its own in CalendarV2.test.tsx).
 *
 * What the host owns, and what these guard:
 *   - the first load: a skeleton, then the page with what was read;
 *   - load failure (#185): a failed INITIAL fetch renders the error banner +
 *     retry instead of a normal-looking empty calendar; a failed BACKGROUND
 *     reload toasts and keeps the loaded page (PR #463 review);
 *   - CSV export of every assignment, an undated one included;
 *   - the Google connection: Sync's toast and reload, and a failed status
 *     read never reading as "disconnected";
 *   - the toasts for a connect that came back with or without access.
 *
 * The page itself is stubbed to a probe that shows the props it was handed
 * and exposes its callbacks as buttons.
 */

import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { act, render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

// Stable across renders, as the real hooks' values are (between URL changes).
const nav = vi.hoisted(() => {
  const replace = vi.fn();
  return { params: new URLSearchParams(""), replace, router: { replace, push: vi.fn() } };
});
vi.mock("next/navigation", () => ({
  useRouter: () => nav.router,
  useSearchParams: () => nav.params,
}));

vi.mock("@/context/UserContext", () => ({
  useUser: () => ({ userId: "u1", userReady: true }),
}));

// Hoisted shared spies so tests can assert on toast traffic (the background
// reload failure surfaces as a toast, not the banner).
const toastSpies = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  warn: vi.fn(),
}));
vi.mock("../ToastProvider", () => ({
  useToast: () => toastSpies,
}));

vi.mock("@/lib/useConfirm", () => ({
  useConfirm: () => ({ armed: false, trigger: vi.fn(), reset: vi.fn() }),
}));

vi.mock("../DocumentUploadModal", () => ({
  DocumentUploadModal: ({ open }: { open: boolean }) => (open ? <div data-testid="upload-modal" /> : null),
}));

vi.mock("./CalendarSkeleton", () => ({
  CalendarLoading: () => <div data-testid="calendar-skeleton" />,
}));

vi.mock("../TopBar", () => ({
  TopBar: ({ title }: { title?: React.ReactNode }) => <h1>{title}</h1>,
}));

vi.mock("../calendar/GoogleEventsModal", () => ({
  GOOGLE_EVENTS_DAYS: 60,
  GoogleEventsModal: ({ events }: { events: unknown[] }) => <div data-testid="google-events">{events.length}</div>,
}));

type PageProps = {
  assignments: { id: string; title: string }[];
  courses: unknown[];
  googleConnected: boolean;
  onImportSyllabus: () => void;
  onSyncGoogle: () => void;
  onViewGoogleEvents: () => void;
  onExportCsv: () => void;
  onReload: () => void;
};
vi.mock("../calendar/v2/CalendarV2", () => ({
  CalendarV2: (p: PageProps) => (
    <div data-testid="calendar-page" data-google={String(p.googleConnected)}>
      <ul>{p.assignments.map((a) => <li key={a.id}>{a.title}</li>)}</ul>
      <button onClick={p.onImportSyllabus}>import</button>
      <button onClick={p.onSyncGoogle}>sync</button>
      <button onClick={p.onViewGoogleEvents}>events</button>
      <button onClick={p.onExportCsv}>csv</button>
      <button onClick={p.onReload}>reload</button>
    </div>
  ),
}));

vi.mock("@/lib/api", () => ({
  getAllAssignments: vi.fn(() => Promise.resolve({ assignments: [] })),
  getCourses: vi.fn(() => Promise.resolve({ courses: [] })),
  getCalendarStatus: vi.fn(() => Promise.resolve({ connected: false })),
  disconnectCalendar: vi.fn(),
  syncCalendar: vi.fn(),
  calendarAuthUrl: vi.fn(() => "#"),
  importGoogleEvents: vi.fn(),
}));

import { Calendar } from "./Calendar";
import { getAllAssignments, getCalendarStatus, importGoogleEvents, syncCalendar } from "@/lib/api";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.mocked(getCalendarStatus).mockImplementation(() => Promise.resolve({ connected: false }));
});

const ONE = {
  assignments: [
    { id: "a-1", title: "Problem Set 4", course_id: "c-1", course_code: "CS101", course_name: "Intro CS", due_date: "2026-03-20", assignment_type: "homework", notes: "" },
  ],
} as never;

describe("Calendar — loading", () => {
  it("shows the skeleton before data loads, then the calendar with what was read", async () => {
    vi.mocked(getAllAssignments).mockResolvedValueOnce(ONE);
    render(<Calendar />);
    expect(screen.getByTestId("calendar-skeleton")).toBeInTheDocument();
    expect(screen.queryByTestId("calendar-page")).toBeNull();
    const page = await screen.findByTestId("calendar-page");
    expect(screen.queryByTestId("calendar-skeleton")).toBeNull();
    expect(page).toHaveTextContent("Problem Set 4");
    expect(page.getAttribute("data-google")).toBe("false");
  });

  it("an undated assignment reaches the calendar like any other (it lists it under No date yet)", async () => {
    vi.mocked(getAllAssignments).mockResolvedValueOnce({
      assignments: [{ id: "a-nodate", title: "Participation", due_date: null }],
    } as never);
    render(<Calendar />);
    expect(await screen.findByTestId("calendar-page")).toHaveTextContent("Participation");
  });

  it("Import syllabus opens the upload", async () => {
    render(<Calendar />);
    await screen.findByTestId("calendar-page");
    expect(screen.queryByTestId("upload-modal")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "import" }));
    expect(screen.getByTestId("upload-modal")).toBeInTheDocument();
  });
});

describe("Calendar — load failure (#185)", () => {
  it("shows an error banner with retry instead of the empty calendar when load fails", async () => {
    vi.mocked(getAllAssignments).mockRejectedValueOnce(new Error("HTTP 500"));
    render(<Calendar />);
    const banner = await screen.findByTestId("calendar-load-error");
    expect(banner).toBeInTheDocument();
    expect(screen.getByTestId("calendar-load-retry")).toBeInTheDocument();
    // The failure must not masquerade as a legitimately empty account.
    expect(screen.queryByTestId("calendar-page")).toBeNull();
    expect(screen.queryByTestId("calendar-skeleton")).toBeNull();
  });

  it("retry re-fetches; a successful retry clears the banner and renders the calendar", async () => {
    vi.mocked(getAllAssignments).mockRejectedValueOnce(new Error("HTTP 500"));
    render(<Calendar />);
    const retry = await screen.findByTestId("calendar-load-retry");
    // The once-rejection is consumed; the base mock resolves from here on.
    fireEvent.click(retry);
    await waitFor(() => expect(screen.queryByTestId("calendar-load-error")).toBeNull());
    expect(await screen.findByTestId("calendar-page")).toBeInTheDocument();
  });

  it("a failing BACKGROUND reload toasts and keeps the loaded page — never the banner (PR #463 review)", async () => {
    vi.mocked(getAllAssignments).mockResolvedValueOnce(ONE);
    render(<Calendar />);
    await screen.findByText("Problem Set 4");

    // The reload the page asks for after an edit fails.
    vi.mocked(getAllAssignments).mockRejectedValueOnce(new Error("HTTP 500"));
    fireEvent.click(screen.getByRole("button", { name: "reload" }));

    await waitFor(() =>
      expect(toastSpies.error).toHaveBeenCalledWith(
        expect.stringContaining("Couldn't refresh the calendar"),
      ),
    );
    // The already-loaded page survives: no full-page banner, its data intact.
    expect(screen.queryByTestId("calendar-load-error")).toBeNull();
    expect(screen.getByText("Problem Set 4")).toBeInTheDocument();
  });
});

describe("Calendar — Export as CSV", () => {
  it("exports every assignment; an undated cell is empty and quoted text is preserved", async () => {
    vi.mocked(getAllAssignments).mockResolvedValueOnce({
      assignments: [{ id: "a-nodate", title: 'Participation, "discussion"', course_code: "CS101", due_date: null, assignment_type: "other", notes: 'Bring "notes"' }],
    } as never);
    const createObjectURL = vi.fn<(blob: Blob) => string>(() => "blob:calendar-csv");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", class extends URL {
      static createObjectURL = createObjectURL;
      static revokeObjectURL = revokeObjectURL;
    });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    try {
      render(<Calendar />);
      await screen.findByText('Participation, "discussion"');
      fireEvent.click(screen.getByRole("button", { name: "csv" }));

      const blob = createObjectURL.mock.calls[0][0] as Blob;
      const csv = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsText(blob);
      });
      expect(csv).toBe('"Title","Course","Type","Due Date","Notes"\n"Participation, ""discussion""","CS101","other","","Bring ""notes"""');
      expect(click).toHaveBeenCalledTimes(1);
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:calendar-csv");
      expect(toastSpies.success).toHaveBeenCalledWith("Exported 1 row.");
    } finally {
      click.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("text a spreadsheet would run as a formula is exported as text; a date and plain text are untouched", async () => {
    vi.mocked(getAllAssignments).mockResolvedValueOnce({
      assignments: [
        { id: "a-formula", title: '=HYPERLINK("https://example.test","Click")', course_code: "+CS101", due_date: "2026-03-25", assignment_type: "@type", notes: "-1 point if late" },
        { id: "a-plain", title: "Problem Set 4", course_code: "MATH210", due_date: null, assignment_type: "homework", notes: "\tindented" },
      ],
    } as never);
    const createObjectURL = vi.fn<(blob: Blob) => string>(() => "blob:calendar-csv");
    vi.stubGlobal("URL", class extends URL {
      static createObjectURL = createObjectURL;
      static revokeObjectURL = vi.fn();
    });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    try {
      render(<Calendar />);
      await screen.findByText("Problem Set 4");
      fireEvent.click(screen.getByRole("button", { name: "csv" }));

      const blob = createObjectURL.mock.calls[0][0] as Blob;
      const csv = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsText(blob);
      });
      expect(csv.split("\n").slice(1)).toEqual([
        `"'=HYPERLINK(""https://example.test"",""Click"")","'+CS101","'@type","2026-03-25","'-1 point if late"`,
        `"Problem Set 4","MATH210","homework","","'\tindented"`,
      ]);
    } finally {
      click.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("with nothing on the calendar it says so and downloads nothing", async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    try {
      render(<Calendar />);
      await screen.findByTestId("calendar-page");
      fireEvent.click(screen.getByRole("button", { name: "csv" }));
      expect(toastSpies.warn).toHaveBeenCalledWith("Nothing to export.");
      expect(click).not.toHaveBeenCalled();
    } finally {
      click.mockRestore();
    }
  });
});

describe("Calendar — Google", () => {
  it("a refresh whose status read fails keeps Google connected (unknown is not disconnected)", async () => {
    vi.mocked(getCalendarStatus).mockResolvedValueOnce({ connected: true }).mockRejectedValueOnce(new Error("offline"));
    vi.mocked(syncCalendar).mockResolvedValueOnce({ synced_count: 2 } as never);
    render(<Calendar />);
    await waitFor(() => expect(screen.getByTestId("calendar-page").getAttribute("data-google")).toBe("true"));
    fireEvent.click(screen.getByRole("button", { name: "sync" }));
    await waitFor(() => expect(toastSpies.success).toHaveBeenCalledWith("Synced 2 events to Google."));
    await waitFor(() => expect(getCalendarStatus).toHaveBeenCalledTimes(2));
    expect(screen.getByTestId("calendar-page").getAttribute("data-google")).toBe("true");
  });

  it("marks the screen with the connection only once it is known (the deadlines tour reads it)", async () => {
    let answer: (status: { connected: boolean }) => void = () => {};
    vi.mocked(getCalendarStatus).mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    vi.mocked(getAllAssignments).mockResolvedValueOnce(ONE);
    render(<Calendar />);
    // The page is up on its default, "not connected", before the status read answers.
    const page = await screen.findByTestId("calendar-page");
    expect(page.getAttribute("data-google")).toBe("false");
    const marked = screen.getByTestId("calendar-screen");
    expect(marked.contains(page)).toBe(true);
    expect(marked.hasAttribute("data-google")).toBe(false);
    await act(async () => { answer({ connected: true }); });
    expect(marked.getAttribute("data-google")).toBe("connected");
  });

  it("marks a calendar with no Google connection, and one whose status could not be read, as off", async () => {
    render(<Calendar />);
    await waitFor(() => expect(screen.getByTestId("calendar-screen").getAttribute("data-google")).toBe("off"));
    cleanup();
    vi.mocked(getCalendarStatus).mockRejectedValueOnce(new Error("offline"));
    render(<Calendar />);
    await waitFor(() => expect(screen.getByTestId("calendar-screen").getAttribute("data-google")).toBe("off"));
  });

  it("View Google events reads the next 60 days and opens the list", async () => {
    vi.mocked(importGoogleEvents).mockResolvedValueOnce({ events: [{ google_event_id: "g1" }, { google_event_id: "g2" }] } as never);
    render(<Calendar />);
    await screen.findByTestId("calendar-page");
    fireEvent.click(screen.getByRole("button", { name: "events" }));
    expect(await screen.findByTestId("google-events")).toHaveTextContent("2");
    expect(importGoogleEvents).toHaveBeenCalledWith("u1", 60);
  });
});

describe("Calendar — a Google Calendar connect that came back", () => {
  afterEach(() => {
    nav.params = new URLSearchParams("");
  });

  it("with access: says so, shows Google as connected and clears the marker", async () => {
    nav.params = new URLSearchParams("connected=true");
    vi.mocked(getCalendarStatus).mockResolvedValue({ connected: true });
    render(<Calendar />);
    await waitFor(() => expect(toastSpies.success).toHaveBeenCalledWith("Google Calendar connected"));
    expect(nav.replace).toHaveBeenCalledWith("/calendar");
    await waitFor(() => expect(screen.getByTestId("calendar-page").getAttribute("data-google")).toBe("true"));
  });

  it.each([
    ["access_denied", "access wasn't allowed"],
    ["scope_denied", "needs permission to see and add your events"],
    ["oauth_exchange_failed", "couldn't be connected. Please try again."],
  ])("without access: explains calendar_error=%s and clears it", async (code, words) => {
    nav.params = new URLSearchParams(`calendar_error=${code}`);
    render(<Calendar />);
    await waitFor(() => expect(toastSpies.error).toHaveBeenCalledWith(expect.stringContaining(words)));
    expect(toastSpies.error).toHaveBeenCalledTimes(1);
    expect(nav.replace).toHaveBeenCalledWith("/calendar");
  });
});
