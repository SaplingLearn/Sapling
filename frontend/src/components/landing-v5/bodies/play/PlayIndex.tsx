'use client';

/**
 * Everything else, as the workspace's short coda: the kit's three index
 * lines (INDEX_ITEMS) on one row of three on a wider screen, under one
 * hairline, so it never reads as a second hairline list right above the
 * answers' accordion, and in less air than a full section (it follows the
 * workspace as its afterword, and the ending arrives sooner). No cards, no
 * pictures: a name and one line each, each a fact the app supports.
 */
import { INDEX_ITEMS, LandingSection, SENTENCE } from '../../kit';

const NAME = 'm-0 font-display text-[length:clamp(1.25rem,_1.7vw,_1.5rem)] font-semibold leading-[1.25] tracking-[-0.01em] text-moss-900';

export function PlayIndex() {
  return (
    <LandingSection
      id="also"
      label="Also in Sapling"
      statement="Everything else you study with."
      layout="text"
      step="d2"
      className="pt-[clamp(40px,_7vh,_88px)] pb-[clamp(24px,_4vh,_48px)]"
    >
      <ul className="m-0 grid list-none gap-x-12 gap-y-6 border-t border-moss-200 p-0 pt-6 sm:grid-cols-3">
        {INDEX_ITEMS.map((item) => (
          <li key={item.name} className="flex flex-col gap-1.5">
            <h3 className={NAME}>{item.name}</h3>
            <p className={SENTENCE}>{item.line}</p>
          </li>
        ))}
      </ul>
    </LandingSection>
  );
}
