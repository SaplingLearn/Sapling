import React from "react";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { SECTION_GROUPS, sectionHref } from "./sections";

/**
 * The admin console's home: a card for every admin surface, grouped by what
 * it is for. A card is a link, to `/admin?section=<key>` for a section the
 * console draws and to the page itself for the two that have their own
 * (usage and cost, check items). The home makes no admin call of its own.
 */
export function AdminHome() {
  return (
    <div className="flex flex-col gap-8 px-8 py-6" data-testid="admin-home">
      {SECTION_GROUPS.map((group) => (
        <section key={group.title} aria-labelledby={`admin-group-${group.title}`} className="flex flex-col gap-3">
          <h2 id={`admin-group-${group.title}`} className="label-micro m-0">{group.title}</h2>
          <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 list-none m-0 p-0">
            {group.sections.map((section) => (
              <li key={section.key} className="flex">
                <Link href={sectionHref(section)} data-testid={`admin-card-${section.key}`}
                  className="card flex flex-1 flex-col gap-1.5 p-4 no-underline text-text transition-colors hover:border-border-strong hover:bg-bg-subtle">
                  <span className="flex items-center gap-2 text-lg font-semibold">
                    <span className="text-accent-ink flex" aria-hidden><Icon name={section.icon} size={16} /></span>
                    {section.label}
                  </span>
                  <span className="text-sm text-text-dim">{section.blurb}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** The way back to the home's cards, for the top of a section or an admin page. */
export function AdminBackLink() {
  return (
    <Link href="/admin" className="text-text-muted no-underline hover:text-text" data-testid="admin-back">
      <span aria-hidden>← </span>All sections
    </Link>
  );
}
