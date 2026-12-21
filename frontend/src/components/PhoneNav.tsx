"use client";

/**
 * The phone's navigation bar (≤768px, `useIsMobile`). The app has one layout,
 * the side rail (SideNav, owner 2026-12-20); a phone has no room for a rail,
 * so ShellFrame draws this 56px sticky bar above `<main>` instead.
 *
 *  - A hamburger opens a panel with the nav list's sections (lib/navFeatures.ts
 *    through `useVisibleNavSections`, the same list SideNav renders), each
 *    section's rows under its label.
 *  - The right-side cluster holds settings, report, admin and account.
 */

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Avatar } from "./Avatar";
import { Icon } from "./Icon";
import { ShellActions } from "./ShellActions";
import { SaplingWordmark } from "./SaplingWordmark";
import { RETENTION_NAV_HREF, RetentionDueDot } from "./RetentionDueDot";
import { useUser } from "@/context/UserContext";
import { useScreenPrefetch } from "@/lib/useScreenPrefetch";
import { useRetentionNavDue } from "./useRetentionNav";
import type { NavSection } from "@/lib/navFeatures";
import { useVisibleNavSections } from "@/lib/useNavSections";
import { STUDY_TOOL_PATHS } from "@/lib/toolHrefs";
import { cn } from "@/lib/cn";

function isActiveItem(pathname: string, href: string): boolean {
  if (href === "/dashboard") return pathname === "/" || pathname.startsWith("/dashboard");
  // The Study tools are pages of their own; Study stays lit while you're in one.
  if (href === "/study" && STUDY_TOOL_PATHS.some(p => pathname === p || pathname.startsWith(p + "/"))) return true;
  return pathname === href || pathname.startsWith(href + "/");
}

export function PhoneNav() {
  const pathname = usePathname() || "/";
  const { userName, avatarUrl, isAdmin, isAuthenticated } = useUser();
  const sections = useVisibleNavSections();
  // hide_study hides the check's page: the closed menu then carries no dot
  const { due: retentionDue } = useRetentionNavDue();
  const [menuOpen, setMenuOpen] = React.useState(false);
  const menuRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  React.useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <nav
      role="navigation"
      aria-label="Primary"
      className="h-14 min-h-14 bg-bg-topbar border-b border-b-border flex items-center sticky top-0 z-20 gap-2 py-0 px-3"
    >
      <div ref={menuRef} className="relative">
        <button
          aria-label={retentionDue ? "Navigation menu, retention check due" : "Navigation menu"}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((o) => !o)}
          className="relative p-1.5 flex flex-col justify-center gap-1 min-w-11 min-h-11 items-center"
        >
          {/* A126: the closed menu hides the Study row, so the button carries the dot */}
          {retentionDue && !menuOpen && <RetentionDueDot testid="phonenav-menu-retention-due" overlay />}
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className={cn(
                "w-4.5 h-0.5 rounded-full bg-text-dim [transition:transform_var(--dur-fast)_var(--ease),_opacity_var(--dur-fast)_var(--ease)]",
                menuOpen && i === 1 ? "opacity-0" : "opacity-100",
                menuOpen && i === 0 && "[transform:rotate(45deg)_translateY(--spacing(1))]",
                menuOpen && i === 2 && "[transform:rotate(-45deg)_translateY(--spacing(-1))]",
              )}
            />
          ))}
        </button>
        {menuOpen && <MenuPanel pathname={pathname} sections={sections} />}
      </div>

      {/* Logo — the approved wordmark (#728). */}
      <Link href="/dashboard" aria-label="Sapling — home" className="flex items-center no-underline">
        <SaplingWordmark width={88} decorative />
      </Link>

      <div className="flex items-center gap-2 ml-auto">
        {isAuthenticated && (
          <>
            <ShellActions />
            {isAdmin && (
              <Link
                href="/admin"
                aria-label="Admin"
                title="Admin"
                className={cn("inline-flex items-center justify-center w-11 h-11 rounded-sm [transition:background_var(--dur-fast)_var(--ease),_color_var(--dur-fast)_var(--ease)]", pathname.startsWith("/admin") ? "text-text" : "text-text-muted")}
                onMouseEnter={(e) => { e.currentTarget.style.background = "var(--bg-soft)"; e.currentTarget.style.color = "var(--text)"; }}
                onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = pathname.startsWith("/admin") ? "var(--text)" : "var(--text-muted)"; }}
              >
                <Icon name="shield" size={16} />
              </Link>
            )}
            <div
              aria-label={userName || "Account"}
              title={userName || "Account"}
              className="flex items-center gap-2 p-0.75 rounded-full"
            >
              <Avatar name={userName || "?"} size={30} img={avatarUrl || undefined} />
            </div>
          </>
        )}
      </div>
    </nav>
  );
}

function MenuPanel({ pathname, sections }: { pathname: string; sections: NavSection[] }) {
  const { due: retentionDue } = useRetentionNavDue();
  const prefetch = useScreenPrefetch();
  return (
    <div
      className="absolute top-full mt-1.5 left-0 min-w-60 py-1.5 px-0 bg-bg-panel border border-border rounded-md shadow-md z-100"
    >
      {sections.map((g, i) => (
        <React.Fragment key={g.label}>
          {i > 0 && <div className="h-px bg-border my-1.5 mx-2" aria-hidden />}
          <div
            className="label-micro pt-2 px-3.5 pb-1"
          >
            {g.label}
          </div>
          {g.items.map((item) => {
            const itemActive = isActiveItem(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn("flex items-center gap-2.5 py-2.5 px-3.5 min-h-11 box-border text-base no-underline [transition:background_var(--dur-fast)_var(--ease)]", itemActive ? "font-bold" : "font-medium", itemActive ? "text-text" : "text-text-dim")}
                onFocus={() => prefetch(item.href)}
                onMouseEnter={(e) => { prefetch(item.href); e.currentTarget.style.background = "var(--bg-soft)"; }}
                onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}
              >
                <Icon name={item.icon} size={15} />
                {item.label}
                {retentionDue && item.href === RETENTION_NAV_HREF && (
                  <RetentionDueDot testid="phonenav-retention-due" />
                )}
              </Link>
            );
          })}
        </React.Fragment>
      ))}
    </div>
  );
}
