/**
 * The admin console's sections: what the home's cards list, and what
 * `/admin?section=<key>` opens.
 *
 * A section either draws inside the console (its body is in
 * `Admin.tsx::SECTION_BODIES`) or is a page of its own (`href`). Both kinds
 * get a card, so the home is the way in to every admin surface.
 */

/** The sections the console itself draws. */
export const CONSOLE_SECTIONS = [
  "users", "allowlist", "roles", "passkeys", "plans", "promos", "flags", "achievements", "cosmetics",
  "journal", "email", "analytics", "audit", "feedback",
] as const;

export type SectionKey = (typeof CONSOLE_SECTIONS)[number];

export interface AdminSection {
  /** A console section's key, or a page's own name (its card's testid). */
  key: string;
  label: string;
  /** One line under the card's title: what you can do there. */
  blurb: string;
  /** An `Icon` name. */
  icon: string;
  /** Set for a page outside the console; unset = `/admin?section=<key>`. */
  href?: string;
}

export interface AdminSectionGroup {
  title: string;
  sections: AdminSection[];
}

export const SECTION_GROUPS: AdminSectionGroup[] = [
  {
    title: "People",
    sections: [
      { key: "users", label: "Users", icon: "users", blurb: "Everyone with access: remove access, open account tools and AI usage." },
      { key: "allowlist", label: "Allowlist", icon: "check", blurb: "The waitlist: approve, invite or revoke by email." },
      { key: "roles", label: "Roles", icon: "shield", blurb: "Create roles and give them to people." },
      { key: "passkeys", label: "Passkeys", icon: "lock", blurb: "The second factor on this console: yours and every admin's." },
    ],
  },
  {
    title: "Product",
    sections: [
      { key: "plans", label: "Plans", icon: "bolt", blurb: "AI tiers and their daily limits, and who spends the most." },
      { key: "promos", label: "Promos", icon: "star", blurb: "Promo cards: the /card link, premium spots and claims." },
      { key: "flags", label: "Flags", icon: "flask", blurb: "Turn a feature on or off, for everyone or for one student." },
      { key: "achievements", label: "Achievements", icon: "trophy", blurb: "The achievement catalog: drafts, what is live, and triggers." },
      { key: "cosmetics", label: "Cosmetics", icon: "palette", blurb: "Avatar frames, banners, name colors and titles." },
    ],
  },
  {
    title: "Content",
    sections: [
      { key: "journal", label: "Journal", icon: "pencil", blurb: "Write, publish and delete the articles on /news." },
      { key: "email", label: "Email", icon: "send", blurb: "Send a broadcast to an audience, with a preview first." },
    ],
  },
  {
    title: "Insight",
    sections: [
      { key: "analytics", label: "Overview", icon: "sparkle", blurb: "Sign-ups, approvals and roles at a glance." },
      { key: "usage", label: "Usage and cost", icon: "target", href: "/admin/analytics", blurb: "Activity, AI spend, errors and the learning loop's numbers." },
      { key: "check-items", label: "Check items", icon: "doc", href: "/admin/check-items", blurb: "Review questions the linter, a key check or students flagged." },
      { key: "audit", label: "Audit", icon: "clock", blurb: "Every admin action, newest first." },
      { key: "feedback", label: "Feedback", icon: "heart", blurb: "Ratings, comments and issue reports from students." },
    ],
  },
];

/** The console home. */
export const ADMIN_HOME = "/admin";

export const sectionHref = (section: AdminSection): string =>
  section.href ?? `${ADMIN_HOME}?section=${section.key}`;

const isConsoleSection = (key: string): key is SectionKey => (CONSOLE_SECTIONS as readonly string[]).includes(key);

/** The console section a `?section=` value names; null (the home) for none or one it does not know. */
export function consoleSection(param: string | null): (AdminSection & { key: SectionKey }) | null {
  if (!param || !isConsoleSection(param)) return null;
  const found = SECTION_GROUPS.flatMap((g) => g.sections).find((s) => s.key === param && !s.href);
  return found ? { ...found, key: param } : null;
}
