"use client";
import React from "react";
import { SearchField } from "@/components/ui/SearchField";
import { SearchFieldDivider, SearchFieldMenu } from "@/components/ui/SearchFieldMenu";
import { BadgeArt } from "@/components/growth/BadgeArt";
import { discVars } from "@/components/growth/levels";
import {
  CATEGORIES, RARITY_ORDER, RARITY_LABEL, SHOW_OPTIONS, SORT_OPTIONS,
  matchesQuery, matchesShow, sortBadges,
  type Badge, type ShowFilter, type SortKey,
} from "@/lib/achievements/catalog";
import { BadgeTile } from "./BadgeTile";
import { BadgeDetail } from "./BadgeDetail";
import s from "./achievements.module.css";

/** A category shows this many badges until "Show all". */
export const CATEGORY_LIMIT = 14;
const TILE_MIN = 128;
const GAP = 4;

export interface AllBadgesProps {
  badges: Badge[];
  openKey: string | null;
  celebrateKey: string | null;
  unseen: Set<string>;
  shelfIds: string[];
  onOpen: (key: string) => void;
  onClose: () => void;
  onShelf: (next: string[]) => void;
}

/** Every badge, by category: search, sort and show sit in one field. */
export function AllBadges(props: AllBadgesProps) {
  const { badges } = props;
  const [q, setQ] = React.useState("");
  const [show, setShow] = React.useState<ShowFilter>("all");
  const [sort, setSort] = React.useState<SortKey>("earned");
  const [expanded, setExpanded] = React.useState<Set<string>>(new Set());

  const inQuery = badges.filter((b) => matchesQuery(b, q));
  const showOptions = SHOW_OPTIONS.map((o) => ({ ...o, count: inQuery.filter((b) => matchesShow(b, o.value)).length }));
  const visible = sortBadges(inQuery.filter((b) => matchesShow(b, show)), sort);
  const sections = CATEGORIES
    .map((c) => ({ ...c, items: visible.filter((b) => b.category === c.id), total: badges.filter((b) => b.category === c.id) }))
    .filter((c) => c.items.length > 0);

  return (
    <section className={s.section} aria-labelledby="all-badges">
      <h2 id="all-badges" className={s.sectionTitle}>All badges</h2>
      <div className="flex items-center mt-3 mb-3.5">
        <SearchField
          value={q}
          onChange={setQ}
          label="Search badges"
          placeholder="Search badges by name or how to earn them"
          testid="achievements-search"
          trailing={
            <>
              <SearchFieldMenu label="Sort" testid="achievements-sort" value={sort} options={SORT_OPTIONS} onChange={setSort} />
              <SearchFieldDivider />
              <SearchFieldMenu label="Show" testid="achievements-show" value={show} options={showOptions} onChange={setShow} />
            </>
          }
        />
      </div>
      <Key />
      {sections.length === 0 ? (
        <div className={s.peek} data-testid="achievements-empty">
          <img src="/achievements/squirrel-peek.svg" alt="" />
          <div className="text-base">No badges match{q ? ` “${q}”` : " this view"}.</div>
          <button type="button" className="btn btn--sm" onClick={() => { setQ(""); setShow("all"); }}>Show every badge</button>
        </div>
      ) : sections.map((c) => {
        const all = expanded.has(c.id) || q.trim() !== "";
        const items = all ? c.items : c.items.slice(0, CATEGORY_LIMIT);
        return (
          <div key={c.id} className={s.cat} data-testid={`achievements-category-${c.id}`}>
            <div className={s.catHead}>
              <h3>{c.label}</h3>
              <span>{c.total.filter((b) => b.n > 0).length} of {c.total.length} earned</span>
            </div>
            <CategoryGrid {...props} items={items} />
            {!all && c.items.length > CATEGORY_LIMIT && (
              <button type="button" className={`btn btn--sm btn--link ${s.more}`}
                      onClick={() => setExpanded(new Set([...expanded, c.id]))}>
                Show all {c.items.length}
              </button>
            )}
          </div>
        );
      })}
    </section>
  );
}

/** How many tiles fit a row, so the detail can open under the right one. */
function useColumns(ref: React.RefObject<HTMLDivElement | null>) {
  const [width, setWidth] = React.useState(0);
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  const cols = Math.max(1, Math.floor((width + GAP) / (TILE_MIN + GAP)));
  return { cols, colWidth: cols ? (width + GAP) / cols : TILE_MIN };
}

function CategoryGrid({ items, openKey, celebrateKey, unseen, shelfIds, onOpen, onClose, onShelf }: AllBadgesProps & { items: Badge[] }) {
  const ref = React.useRef<HTMLDivElement | null>(null);
  const { cols, colWidth } = useColumns(ref);
  const openIdx = items.findIndex((b) => b.key === openKey);
  const rowEnd = openIdx < 0 ? -1 : Math.min(items.length - 1, (Math.floor(openIdx / cols) + 1) * cols - 1);
  const notch = openIdx < 0 ? 0 : (openIdx % cols + 0.5) * colWidth - GAP / 2;
  return (
    <div ref={ref} className={s.grid}>
      {items.map((b, i) => (
        <React.Fragment key={b.key}>
          <BadgeTile badge={b} open={b.key === openKey} onOpen={onOpen}
                     isNew={b.tiers.some((t) => unseen.has(t.id))} />
          {i === rowEnd && (
            <BadgeDetail badge={items[openIdx]} notch={notch} celebrate={celebrateKey === items[openIdx].key}
                         shelfIds={shelfIds} onShelf={onShelf} onClose={onClose} />
          )}
        </React.Fragment>
      ))}
    </div>
  );
}

/** One line that says what the discs and marks mean. */
function Key() {
  return (
    <ul className={s.key} aria-label="Key">
      <li className="label-micro">Key</li>
      <li><BadgeArt rarity="common" locked size={20} blank />Not earned</li>
      {RARITY_ORDER.map((r) => (
        <li key={r}><BadgeArt rarity={r} locked={false} size={20} blank />{RARITY_LABEL[r]}</li>
      ))}
      <li>
        <span className={s.keyPips} aria-hidden="true">
          <i className={`${s.pip} ${s.pipOn}`} style={discVars("common", false) as React.CSSProperties} />
          <i className={`${s.pip} ${s.pipOn}`} style={discVars("uncommon", false) as React.CSSProperties} />
          <i className={s.pip} />
        </span>
        Levels up in tiers
      </li>
      <li><BadgeArt art="secret" rarity="common" locked size={20} />Hidden until found</li>
      <li><span className={s.newDot + " " + s.keyDot} aria-hidden="true" />New</li>
    </ul>
  );
}
