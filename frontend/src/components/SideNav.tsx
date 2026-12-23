"use client";

import React from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Avatar } from "./Avatar";
import { Icon } from "./Icon";
import { ReportIssueFlow } from "./ReportIssueFlow";
import { SaplingWordmark } from "./SaplingWordmark";
import { useUser } from "@/context/UserContext";
import { useScreenPrefetch } from "@/lib/useScreenPrefetch";
import { useRetentionDue } from "@/context/RetentionDueContext";
import type { NavItem } from "@/lib/navFeatures";
import { useVisibleNavSections } from "@/lib/useNavSections";
import { RETENTION_NAV_HREF, RetentionDueDot } from "./RetentionDueDot";
import { useUnseen } from "@/lib/achievements/unseen";
import fx from "@/components/achievements/badgeFx.module.css";
import { STUDY_TOOL_PATHS } from "@/lib/toolHrefs";
import { cn } from "@/lib/cn";
import { SAPLING_SYMBOL_SRC, saplingSymbolWidth } from "@/lib/saplingSymbol";

type Entry = NavItem;

export const SIDE_NAV_EXPANDED = 200;
export const SIDE_NAV_COLLAPSED = 64;

/* Collapse/expand geometry.
 *
 * Each width keeps its own layout — wide rows run the full width of the rail
 * with the icon 12px inside the pill (so icons line up with the avatar);
 * narrow rows full-width with the icon centred — and the
 * rail animates BETWEEN them rather than snapping. The trick is that nothing
 * uses `justify-content: center` any more (it cannot be interpolated):
 * centring in the narrow rail is expressed as a computed left padding, so
 * margin and padding tween on the same curve and duration as the rail's
 * width and every icon glides from its wide position to the centre. */
const RAIL_PAD_X = { wide: 10, narrow: 6 };
const RAIL_INNER_NARROW = SIDE_NAV_COLLAPSED - 2 * RAIL_PAD_X.narrow;
const ICON_SIZE = 15;
/* Logo slot: the wordmark's height at 112px wide; the collapsed-rail symbol
   is drawn at that same height (its own aspect sets the width). */
const LOGO_SLOT_HEIGHT = 34;
/* The logo's destination: the landing, asked for by name so the middleware's
   signed-in redirect (`landingForSignedIn`) leaves it alone. */
const LANDING_HREF = "/?home=1";
const SYMBOL_WIDTH = saplingSymbolWidth(LOGO_SLOT_HEIGHT);
const ROW = {
  wide: { inset: 0, padX: 12 },
  narrow: { inset: 0, padX: (RAIL_INNER_NARROW - ICON_SIZE) / 2 },
};
/* Wide-rail group header slot: space above the label, the label's line, and
   space below it before the first row. Kept tight so the groups read as one
   list with light dividers, not as separate blocks. */
const HEADER = { above: 12, line: 17, below: 6 };
/* Narrow-rail header slot: room for the group hairline with even space around it. */
const RULE_SLOT_HEIGHT = 29;
/* A row's vertical padding (6px) and the rail's (16px). */
const ROW_PAD_Y = "var(--sp-3)";
const RAIL_PAD_Y = "var(--sp-8)";
/* The profile block's avatar, px; the narrow rail centres it like an icon. */
const AVATAR_SIZE = 30;
/* A fade in waits this beat (see `fade`); a fade out never waits. */
const FADE_IN_DELAY = "90ms";

const GEOMETRY_TRANSITION =
  "margin var(--dur) var(--ease), padding var(--dur) var(--ease), height var(--dur) var(--ease)";

function rowGeometry(collapsed: boolean): React.CSSProperties {
  const r = collapsed ? ROW.narrow : ROW.wide;
  return {
    marginLeft: r.inset,
    marginRight: r.inset,
    paddingTop: ROW_PAD_Y,
    paddingBottom: ROW_PAD_Y,
    paddingLeft: r.padX,
    paddingRight: r.padX,
    overflow: "hidden",
  };
}

/* Text fades rather than mounting/unmounting. Out: immediately and quickly,
   so nothing is visibly squeezed as the rail narrows. In: a beat late, so the
   label arrives once there is room for it. */
function fade(collapsed: boolean): React.CSSProperties {
  return {
    opacity: collapsed ? 0 : 1,
    whiteSpace: "nowrap",
    transition: `opacity var(--dur-fast) var(--ease) ${collapsed ? "0ms" : FADE_IN_DELAY}`,
  };
}

/* Active/hover surfaces.
 *
 * A plain neutral highlight. The selected row is a flat `--bg-soft` fill,
 * which inside the olive rail resolves to a translucent cream wash (see
 * [data-app-sidenav] in globals.css), with the label in bold cream.
 * No rail, no hue on the label: the fill IS the treatment.
 *
 * Hover is the same colour at half strength, so it is unmistakably the
 * weaker, transient state and never reads as a second selection. */
const NAV_ACTIVE_BG = "var(--bg-soft)";
const NAV_HOVER_BG = "color-mix(in srgb, var(--bg-soft) 50%, transparent)";

function isActive(pathname: string, href: string): boolean {
  if (href === "/dashboard") return pathname === "/" || pathname.startsWith("/dashboard");
  // The Study tools are pages of their own; Study stays lit while you're in one.
  if (href === "/study" && STUDY_TOOL_PATHS.some(p => pathname === p || pathname.startsWith(p + "/"))) return true;
  return pathname === href || pathname.startsWith(href + "/");
}

/* Hover: a pointer resting on the rail this long opens it (a cursor passing
 * over on its way to the page's left edge does not), and one that leaves an
 * opened-by-hover rail closes it after this grace, so a brief slip off the
 * edge does not snap it shut. */
export const HOVER_OPEN_MS = 120;
export const HOVER_CLOSE_MS = 250;

type OpenedBy = "hover" | "toggle";

/* The shell's nav (ShellFrame.tsx): always the icon rail, and opening it
 * floats it over the page rather than pushing the page aside.
 * Open is not a stored preference (a nav left open would cover the
 * page for good). Hovering opens it and leaving closes it; the toggle opens
 * it until Escape, a press outside the nav, or a navigation. A navigation
 * ends it for good: coming back to the path it was opened on does not
 * reopen it. Touch never counts as hover (a tap is a press, not a rest). */
function useFloatingOpen(pathname: string, rail: React.RefObject<HTMLElement | null>) {
  const [state, setState] = React.useState<{ open: boolean; path: string; by: OpenedBy }>({ open: false, path: pathname, by: "toggle" });
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearTimer = React.useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  // A new path closes it. Adjusted while rendering (React's pattern for
  // state that follows a prop), so no frame is drawn open on the new page.
  if (state.path !== pathname) setState({ open: false, path: pathname, by: "toggle" });
  const open = state.open && state.path === pathname;
  // A pending hover open or close belongs to the page it started on.
  React.useEffect(() => clearTimer, [pathname, clearTimer]);
  React.useEffect(() => {
    if (!open) return;
    const close = () => setState((s) => ({ ...s, open: false }));
    const onDown = (e: PointerEvent) => {
      if (!rail.current?.contains(e.target as Node)) close();
    };
    // Escape with focus anywhere outside the rail (the rail's own handler
    // takes it inside). Not when something above the page already took it
    // (a menu, a select's list: they prevent the default) or a modal is open.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      close();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, rail]);
  const setOpen = (v: boolean) => {
    clearTimer();
    setState({ open: v, path: pathname, by: "toggle" });
  };
  const hover = {
    onPointerEnter: (e: React.PointerEvent) => {
      if (e.pointerType === "touch") return;
      clearTimer();
      if (open) return;
      timer.current = setTimeout(() => {
        timer.current = null;
        setState({ open: true, path: pathname, by: "hover" });
      }, HOVER_OPEN_MS);
    },
    onPointerLeave: (e: React.PointerEvent) => {
      if (e.pointerType === "touch") return;
      clearTimer();
      if (!open || state.by !== "hover") return;
      timer.current = setTimeout(() => {
        timer.current = null;
        setState((s) => (s.by === "hover" ? { ...s, open: false } : s));
      }, HOVER_CLOSE_MS);
    },
  };
  return { open, setOpen, hover };
}

/* Floating: over its fixed 64px slot. Closed it is the frame's own edge (no
   corners); open it is a panel 8px inside the window, like the page. Never a
   shadow: it would fall on the frame around the panel (the same fill) as a
   darker band that slides while the rail opens and closes. */
const RAIL_FLOATING =
  "absolute bg-sidenav-bg flex flex-col gap-px overflow-hidden [transition:width_var(--dur)_var(--ease),_min-width_var(--dur)_var(--ease),_padding_var(--dur)_var(--ease),_inset_var(--dur)_var(--ease),_border-radius_var(--dur)_var(--ease)]";

/** The rail's state and outer attributes: closed it is the rail, open it
 *  floats over the page until it is closed again. */
function useRail(pathname: string, ref: React.RefObject<HTMLElement | null>) {
  const { open, setOpen, hover } = useFloatingOpen(pathname, ref);
  const collapsed = !open;
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "Escape" || collapsed) return;
    e.stopPropagation();
    setOpen(false);
  };
  return {
    collapsed,
    setCollapsed: (v: boolean) => setOpen(!v),
    className: cn(RAIL_FLOATING, collapsed ? "inset-y-0 left-0 rounded-none" : "inset-y-2 left-2 rounded-md"),
    attrs: { "data-floating": collapsed ? "closed" : "open", onKeyDown, ...hover },
    expanded: !collapsed,
  };
}

/**
 * The rail as the landing page's recording of the app plays it (landing-v5
 * reel/DashboardRecording), on a sample student: it stands on the page the
 * recording says, under that student's name, and a destination tells the
 * recording instead of the router. Nothing is prefetched or read for it,
 * and it shows at every width (a phone's picture of the desktop app).
 */
export type NavRecording = {
  pathname: string;
  userName: string;
  onNavigate: (href: string) => void;
};

/** A link's props in a recording: no prefetch, and a press goes to the
 *  recording (the link itself never navigates). */
function recorded(recording: NavRecording | undefined, href: string) {
  if (!recording) return {};
  return {
    prefetch: false,
    onClick: (e: React.MouseEvent) => {
      e.preventDefault();
      recording.onNavigate(href);
    },
  };
}

/** Who the rail is for and where it stands: the signed-in student on the
 *  route, or a recording's sample student on the recording's page (no
 *  avatar, never an admin, nothing due). */
function useNavSubject(recording: NavRecording | undefined) {
  const here = usePathname() || "/";
  const user = useUser();
  const { due } = useRetentionDue();
  if (recording) {
    return {
      pathname: recording.pathname, userName: recording.userName, avatarUrl: null,
      isAdmin: false, isAuthenticated: true, retentionDue: false, recorded: "" as const,
    };
  }
  return {
    pathname: here, userName: user.userName, avatarUrl: user.avatarUrl,
    isAdmin: user.isAdmin, isAuthenticated: user.isAuthenticated, retentionDue: due, recorded: undefined,
  };
}

const ACHIEVEMENTS_HREF = "/achievements";

export function SideNav({ recording }: { recording?: NavRecording } = {}) {
  const { pathname, userName, avatarUrl, isAdmin, isAuthenticated, retentionDue, recorded: isRecorded } = useNavSubject(recording);
  const railRef = React.useRef<HTMLElement | null>(null);
  const rail = useRail(pathname, railRef);
  const { collapsed, setCollapsed } = rail;
  const sections = useVisibleNavSections();
  const unseen = useUnseen();
  const settingsActive = isActive(pathname, "/settings");
  const [reportOpen, setReportOpen] = React.useState(false);

  const width = collapsed ? SIDE_NAV_COLLAPSED : SIDE_NAV_EXPANDED;

  const nav = (
    <aside
      ref={railRef}
      role="navigation"
      aria-label="Primary"
      // Hook for the pre-hydration mobile guard in globals.css (#110).
      data-app-sidenav=""
      data-recorded={isRecorded}
      {...rail.attrs}
      className={rail.className} style={{ width, minWidth: width, paddingTop: RAIL_PAD_Y, paddingBottom: RAIL_PAD_Y, paddingLeft: collapsed ? RAIL_PAD_X.narrow : RAIL_PAD_X.wide, paddingRight: collapsed ? RAIL_PAD_X.narrow : RAIL_PAD_X.wide }}
    >
      {/* Wide: the wordmark. Narrow: the Sapling symbol, centred. The two
          cross-fade in one fixed-height slot so nothing below shifts, and the
          link stays a live home link in both widths. "Home" is the landing
          (`/`), not /dashboard: the logo is the way back out of the app.
          `?home=1` is what keeps it there — the middleware otherwise sends a
          signed-in visitor on `/` straight back into the app. */}
      <Link
        href={LANDING_HREF}
        aria-label="Sapling — home"
        data-sidenav-logo=""
        {...recorded(recording, LANDING_HREF)}
        className="relative block pb-3.5 box-content overflow-hidden border-b border-b-border mb-2 no-underline" style={{ height: LOGO_SLOT_HEIGHT }}
      >
        <SaplingWordmark
          width={112}
          decorative
          tone="light"
          className="absolute left-1.5 top-0"
          style={fade(collapsed)}
        />
        <img
          src={SAPLING_SYMBOL_SRC}
          alt=""
          aria-hidden
          data-sidenav-symbol=""
          width={SYMBOL_WIDTH}
          height={LOGO_SLOT_HEIGHT}
          draggable={false}
          className={cn("absolute top-0 [filter:brightness(0)_invert(1)]", collapsed ? "opacity-100" : "opacity-0", collapsed ? "[transition:opacity_var(--dur-fast)_var(--ease)_90ms]" : "[transition:opacity_var(--dur-fast)_var(--ease)_0ms]")} style={{ left: (RAIL_INNER_NARROW - SYMBOL_WIDTH) / 2, width: SYMBOL_WIDTH, height: LOGO_SLOT_HEIGHT }}
        />
      </Link>

      {/* The destinations scroll on their own when the viewport is too short
          for them, with the scrollbar hidden (`scrollbarWidth` here, the
          WebKit pseudo-element in globals.css) — a 10px gutter in a 200px
          rail read as clutter, and wheel/trackpad/keyboard scrolling all
          still work. `minHeight: 0` is what lets a flex child shrink below
          its content and scroll at all. */}
      <div
        data-sidenav-scroll=""
        className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden [scrollbar-width:none] flex flex-col gap-px"
      >
      {sections.map((section, i) => (
        <React.Fragment key={section.label}>
          {/* Header slot. Wide: the group label. Narrow: a hairline (none
              above the first group — the logo rule already does that job).
              The slot's height tweens between the two so the rows below
              slide rather than jump, and label/hairline cross-fade.
              Spacing lives in HEADER. */}
          <div
            aria-hidden={collapsed || undefined}
            className="relative shrink-0 overflow-hidden [transition:margin_var(--dur)_var(--ease),_padding_var(--dur)_var(--ease),_height_var(--dur)_var(--ease)]" style={{ height: collapsed ? (i === 0 ? 0 : RULE_SLOT_HEIGHT) : HEADER.above + HEADER.line + HEADER.below }}
          >
            <div
              className="label-micro absolute left-2.5 bottom-1.5 leading-[17px]"
              style={{ ...fade(collapsed) }}
            >
              {section.label}
            </div>
            {i > 0 && (
              <div
                data-sidenav-group-rule=""
                aria-hidden
                className={cn("absolute left-2 right-2 top-4.5 h-px bg-border [transition:opacity_var(--dur-fast)_var(--ease)]", collapsed ? "opacity-100" : "opacity-0")}
              />
            )}
          </div>
          {section.items.map(item => (
            <NavLink
              key={item.href}
              entry={item}
              active={isActive(pathname, item.href)}
              collapsed={collapsed}
              retentionDue={retentionDue && item.href === RETENTION_NAV_HREF}
              newBadges={item.href === ACHIEVEMENTS_HREF && !recording && unseen.ping ? unseen.ids.length : 0}
              recording={recording}
            />
          ))}
        </React.Fragment>
      ))}

      </div>

      {/* The account footer — Collapse, Admin, Report and the profile block — sits
          under one full-width rule, the same line as the logo's, so the pair
          frames the rail top and bottom and the account cluster reads as split
          off from the main nav. Pinned: it never scrolls with the list above. */}
      <div
        data-sidenav-footer=""
        className="flex flex-col gap-px shrink-0 mt-1 pt-2.5 border-t border-t-border"
      >
      {/* Collapse/expand opens the footer, just under its rule and above the
          account block, and is built like a nav row: panel icon + "Collapse" in the wide rail, the
          bare icon in the narrow one — the usual sidebar toggle.
          Same insets, padding and row height as NavLink so it lines up with
          the destinations above it. */}
      <button
        type="button"
        aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        aria-expanded={rail.expanded}
        title={collapsed ? "Expand sidebar" : undefined}
        onClick={() => setCollapsed(!collapsed)}
        {...footerButton(collapsed)}
      >
        <PanelToggleIcon collapsed={collapsed} />
        <span aria-hidden className="flex-1" style={{ ...fade(collapsed) }}>Collapse</span>
      </button>

      {isAdmin && (
        <NavLink
          entry={{ href: "/admin", label: "Admin", icon: "shield" }}
          active={isActive(pathname, "/admin")}
          collapsed={collapsed}
        />
      )}

      {/* Report an issue: a footer button like Collapse, right above the
          profile block. Its dialog renders outside the rail (below), so the
          rail's own Escape and hover handlers never see it. */}
      <button
        type="button"
        data-testid="nav-report-issue"
        aria-label={REPORT_LABEL}
        aria-haspopup="dialog"
        title={collapsed ? REPORT_LABEL : undefined}
        onClick={() => setReportOpen(true)}
        {...footerButton(collapsed)}
      >
        <Icon name="bug" size={ICON_SIZE} />
        <span aria-hidden className="flex-1" style={{ ...fade(collapsed) }}>{REPORT_LABEL}</span>
      </button>

      {/* The profile block carries no rule of its own — the footer's rule
          already opened this cluster, and a second hairline here would box the
          avatar in. The whole block is the Settings button: avatar + name +
          a trailing gear, one link to /settings. */}
      {isAuthenticated && (
        <div className="pt-2.5 px-0 pb-1">
          <div
            className="flex items-center w-full"
          >
            <Link
              href="/settings"
              data-testid="nav-link-settings"
              aria-label="Settings"
              aria-current={settingsActive ? "page" : undefined}
              title={collapsed ? "Settings" : undefined}
              {...recorded(recording, "/settings")}
              className={cn("flex items-center gap-2.5 flex-1 min-w-0 rounded-sm text-left overflow-hidden no-underline [transition:background_var(--dur-fast)_var(--ease),_color_var(--dur-fast)_var(--ease),_margin_var(--dur)_var(--ease),_padding_var(--dur)_var(--ease),_height_var(--dur)_var(--ease)]", settingsActive ? "text-text" : "text-text-dim", settingsActive ? "bg-bg-soft" : "bg-transparent")} style={{ paddingTop: ROW_PAD_Y, paddingBottom: ROW_PAD_Y, paddingLeft: collapsed ? (RAIL_INNER_NARROW - AVATAR_SIZE) / 2 : ROW.wide.padX, paddingRight: collapsed ? (RAIL_INNER_NARROW - AVATAR_SIZE) / 2 : ROW.wide.padX }}
              onMouseEnter={(e) => {
                if (settingsActive) return;
                e.currentTarget.style.background = NAV_HOVER_BG;
                e.currentTarget.style.color = "var(--text)";
              }}
              onMouseLeave={(e) => {
                if (settingsActive) return;
                e.currentTarget.style.background = "transparent";
                e.currentTarget.style.color = "var(--text-dim)";
              }}
            >
              <Avatar name={userName || "?"} size={AVATAR_SIZE} img={avatarUrl || undefined} />
                <div aria-hidden={collapsed || undefined} className="min-w-0 flex-1" style={{ ...fade(collapsed) }}>
                  <div
                    className="text-md font-semibold text-text overflow-hidden text-ellipsis whitespace-nowrap"
                  >
                    {userName || "You"}
                  </div>
                  <div className="text-xs text-text-muted">Account</div>
                </div>
                <span aria-hidden className="inline-flex shrink-0" style={{ ...fade(collapsed) }}>
                  <Icon name="setting" size={ICON_SIZE} />
                </span>
            </Link>
          </div>
        </div>
      )}
      </div>
    </aside>
  );

  // The rail keeps a fixed 64px slot in the row, so opening it never moves
  // the page. Above the page's own sticky chrome, below popovers.
  return (
    <div data-sidenav-slot="" data-recorded={isRecorded} className="relative shrink-0 h-full z-40 w-16">
      {nav}
      {reportOpen && createPortal(<ReportIssueFlow open onClose={() => setReportOpen(false)} />, document.body)}
    </div>
  );
}

const REPORT_LABEL = "Report an issue";

/* A footer button (Collapse, Report): built like a nav row — same insets,
   padding and height as NavLink — icon + label wide, the bare icon narrow. */
function footerButton(collapsed: boolean): React.ButtonHTMLAttributes<HTMLButtonElement> {
  return {
    className: "flex items-center gap-2.5 shrink-0 min-h-9.5 text-md rounded-xs text-text-dim text-left",
    style: { ...rowGeometry(collapsed), transition: `background var(--dur-fast) var(--ease), color var(--dur-fast) var(--ease), ${GEOMETRY_TRANSITION}` },
    onMouseEnter: (e) => {
      e.currentTarget.style.background = NAV_HOVER_BG;
      e.currentTarget.style.color = "var(--text)";
    },
    onMouseLeave: (e) => {
      e.currentTarget.style.background = "transparent";
      e.currentTarget.style.color = "var(--text-dim)";
    },
  };
}

function NavLink({ entry, active, collapsed, retentionDue = false, newBadges = 0, recording }: {
  entry: Entry; active: boolean; collapsed: boolean; retentionDue?: boolean;
  /** Badges earned since the student last opened Achievements: the row pings. */
  newBadges?: number;
  recording?: NavRecording;
}) {
  const label = retentionDue ? `${entry.label}, retention check due`
    : newBadges > 0 ? `${entry.label}, ${newBadges} new` : entry.label;
  // Hover or focus warms the screen's first reads (lib/useScreenPrefetch.ts).
  // A recording warms nothing: its screens are the recording's own.
  const warm = useScreenPrefetch();
  const prefetch = recording ? () => {} : warm;
  return (
    <Link
      href={entry.href}
      {...recorded(recording, entry.href)}
      onFocus={() => prefetch(entry.href)}
      data-testid={`nav-link-${entry.href.slice(1)}`}
      title={collapsed ? label : undefined}
      aria-label={collapsed || retentionDue || newBadges > 0 ? label : undefined}
      className="flex items-center gap-2.5 min-h-9.5 text-md" style={{ ...rowGeometry(collapsed), borderRadius: "var(--r-xs)", background: active ? NAV_ACTIVE_BG : "transparent", color: active ? "var(--text)" : "var(--text-dim)", fontWeight: active ? 600 : 400, transition: `background var(--dur-fast) var(--ease), color var(--dur-fast) var(--ease), ${GEOMETRY_TRANSITION}`, textDecoration: "none" }}
      onMouseEnter={(e) => {
        prefetch(entry.href);
        if (active) return;
        e.currentTarget.style.background = NAV_HOVER_BG;
        e.currentTarget.style.color = "var(--text)";
      }}
      onMouseLeave={(e) => {
        if (active) return;
        e.currentTarget.style.background = "transparent";
        e.currentTarget.style.color = "var(--text-dim)";
      }}
    >
      {/* A126: the dot rides the icon, so the narrow rail shows it too. */}
      <span className="relative inline-flex shrink-0">
        <Icon name={entry.icon} size={ICON_SIZE} />
        {retentionDue && <RetentionDueDot testid="nav-retention-due" overlay />}
        {newBadges > 0 && <span data-testid="nav-achievements-ping" aria-hidden="true" className={fx.pingDot} />}
      </span>
      <span aria-hidden={collapsed || undefined} className="flex-1" style={{ ...fade(collapsed) }}>
        {entry.label}
      </span>
      {newBadges > 0 && (
        <span aria-hidden="true" className="text-xs font-semibold whitespace-nowrap" style={{ ...fade(collapsed) }}>
          {newBadges} new
        </span>
      )}
    </Link>
  );
}

/* The sidebar-toggle glyph: a panel with its left column ruled off and a
   chevron in the open area. Only the chevron moves — it points in (close)
   when the rail is wide and flips to point out (open) when narrow, turning
   about its own centre on the rail's duration so it animates with the
   collapse. Stroke weight and caps match `Icon`. */
function PanelToggleIcon({ collapsed }: { collapsed: boolean }) {
  return (
    <svg
      width={ICON_SIZE}
      height={ICON_SIZE}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className="shrink-0"
    >
      <rect x="3" y="3" width="18" height="18" rx="2.5" />
      <path d="M9 3v18" />
      <path
        d="M16 9l-3 3 3 3"
        className={cn("[transform-box:fill-box] origin-center [transition:transform_var(--dur)_var(--ease)]", collapsed ? "[transform:rotate(180deg)]" : "[transform:none]")}
      />
    </svg>
  );
}
