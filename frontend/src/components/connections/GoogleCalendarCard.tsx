"use client";
import React from "react";
import Link from "next/link";
import { Button } from "@/components/ui";
import { calendarAuthUrl, getCalendarStatus } from "@/lib/api";
import { ConnectionCard, ConnectionDetails, ConnectionFooter, useCardOpen } from "./ConnectionCard";

export const CALENDAR_ABILITIES = [
  { title: "Adds your deadlines", body: "Exams and assignments as calendar events" },
  { title: "Plans study blocks", body: "Time to review before each exam" },
  { title: "Stays in sync", body: "Moved dates update on your calendar" },
] as const;

export type CalendarState = "loading" | "connected" | "not_connected" | "unknown";

/**
 * Google Calendar on /settings/connections, in the shared connection card.
 * Connecting is the same consent flow the Calendar page starts (a full page
 * load to the backend's auth URL, landing on /calendar); syncing and
 * disconnecting stay on the Calendar page.
 */
export function GoogleCalendarCard({
  state,
  open,
  onToggleOpen,
  onConnect,
}: {
  state: CalendarState;
  open: boolean;
  onToggleOpen: () => void;
  onConnect: () => void;
}) {
  const chip =
    state === "loading"
      ? { label: "Checking…", tone: "off" as const }
      : state === "connected"
        ? { label: "Connected", tone: "ok" as const }
        : state === "unknown"
          ? { label: "Couldn't check status", tone: "attention" as const }
          : { label: "Not connected", tone: "off" as const };
  return (
    <ConnectionCard
      idBase="gcal"
      testid="gcal-card"
      name="Google Calendar"
      headingLevel={4}
      status={chip}
      quickAction={
        state === "connected" ? undefined : (
          <Button size="sm" onClick={onConnect} disabled={state === "loading"} aria-label="Connect Google Calendar" data-testid="gcal-connect-collapsed">
            Connect
          </Button>
        )
      }
      open={open}
      onToggleOpen={onToggleOpen}
    >
      <ConnectionDetails
        blurb="Puts your deadlines and study time on your calendar, so you see them next to everything else."
        items={CALENDAR_ABILITIES}
      />
      <ConnectionFooter note="You pick which calendar Sapling writes to.">
        {state === "connected" ? (
          <Link href="/calendar" className="btn btn--sm" data-testid="gcal-open">
            Open Calendar
          </Link>
        ) : (
          <Button size="sm" onClick={onConnect} disabled={state === "loading"} data-testid="gcal-connect">
            Connect Google Calendar
          </Button>
        )}
      </ConnectionFooter>
    </ConnectionCard>
  );
}

/** The card with its status read and its connect action. */
export function GoogleCalendarSection({ userId }: { userId: string }) {
  const [state, setState] = React.useState<CalendarState>("loading");
  const [open, setOpen] = useCardOpen(userId, "google_calendar");
  React.useEffect(() => {
    let cancelled = false;
    getCalendarStatus(userId).then(
      (s) => !cancelled && setState(s.connected ? "connected" : "not_connected"),
      () => !cancelled && setState("unknown"),
    );
    return () => {
      cancelled = true;
    };
  }, [userId]);
  return (
    <GoogleCalendarCard
      state={state}
      open={open}
      onToggleOpen={() => setOpen(!open)}
      onConnect={() => {
        window.location.assign(calendarAuthUrl(userId));
      }}
    />
  );
}
