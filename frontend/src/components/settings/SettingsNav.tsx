"use client";
import React from "react";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { cn } from "@/lib/cn";

export const SETTINGS_TABS = ["profile", "cosmetics", "preferences", "notifications", "plan", "data"] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];

export function isSettingsTab(value: string | null | undefined): value is SettingsTab {
  return (SETTINGS_TABS as readonly string[]).includes(value ?? "");
}

const LABELS: Record<SettingsTab, string> = {
  profile: "Profile",
  cosmetics: "Cosmetics",
  preferences: "Preferences",
  notifications: "Notifications",
  plan: "AI plan",
  data: "Data",
};

const ITEM =
  "flex items-center gap-2 w-full min-h-10 max-md:min-h-11 py-2 px-3 text-md text-left rounded-sm no-underline whitespace-nowrap [transition:background_var(--dur-fast)_var(--ease),_color_var(--dur-fast)_var(--ease)]";
const item = (on: boolean) => cn(ITEM, on ? "bg-bg-soft text-text font-semibold" : "bg-transparent text-text-dim font-normal hover:bg-bg-subtle");

/**
 * The list of Settings sections, down the left of the page (a scrolling row
 * on a phone). Connected accounts is one of them: it lives at its own route,
 * and both routes draw this list so they read as one page.
 *
 * On `/settings` the six sections are in-page tabs (`onSelect`); on
 * `/settings/connections` they are links back to `/settings?tab=…`. Sign out
 * sits at the foot of the list on a wide screen; on a phone the Profile
 * section shows it instead, where a scrolling row would hide it.
 */
export function SettingsNav({
  active,
  onSelect,
  onSignOut,
}: {
  active: SettingsTab | "connections";
  onSelect?: (tab: SettingsTab) => void;
  onSignOut: () => void;
}) {
  return (
    <nav
      aria-label="Settings"
      className="shrink-0 flex md:flex-col md:w-52 gap-0.5 py-4 px-3 md:py-5 md:px-4 border-b border-b-border md:border-b-0 md:border-r md:border-r-border overflow-x-auto md:overflow-y-auto"
    >
      {SETTINGS_TABS.map((t) =>
        onSelect ? (
          <button
            key={t}
            type="button"
            data-testid={`settings-tab-${t}`}
            aria-current={active === t ? "page" : undefined}
            onClick={() => onSelect(t)}
            className={item(active === t)}
          >
            {LABELS[t]}
          </button>
        ) : (
          <Link key={t} href={`/settings?tab=${t}`} data-testid={`settings-tab-${t}`} className={item(false)}>
            {LABELS[t]}
          </Link>
        ),
      )}
      <Link
        href="/settings/connections"
        data-testid="settings-tab-connections"
        aria-current={active === "connections" ? "page" : undefined}
        className={item(active === "connections")}
      >
        Connected accounts
      </Link>
      <div className="hidden md:block mt-auto pt-3 border-t border-t-border">
        <button type="button" data-testid="settings-sign-out" onClick={onSignOut} className={item(false)}>
          <Icon name="logout" size={13} /> Sign out
        </button>
      </div>
    </nav>
  );
}
