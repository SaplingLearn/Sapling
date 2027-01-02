"use client";
/** A block Clov offers, small: enough to decide whether it goes in the notes. */
import React from "react";

import type { ClovBlock } from "@/lib/notes/clovBlocks";

/** How much of a block is shown; all of it is added. */
const SHOWN = 4;
const LABEL = "text-sm font-semibold text-ink-600";
const NAMES = { cards: "Flashcards", table: "Table", chart: "Chart", question: "Practice Question" };

function Inside({ block }: { block: ClovBlock }) {
  if (block.kind === "question") {
    return (
      <>
        <p className="m-0 text-md font-semibold text-ink-800">{block.question}</p>
        <details className="text-md text-ink-600"><summary className="cursor-pointer">Show the answer</summary>{block.answer}</details>
      </>
    );
  }
  if (block.kind === "cards") {
    return (
      <ul className="m-0 p-0 list-none flex flex-col gap-1.5 text-md text-ink-800">
        {block.cards.slice(0, SHOWN).map(card => (
          <li key={card.front}><span className="font-semibold">{card.front}</span><span className="block text-ink-600">{card.back}</span></li>
        ))}
      </ul>
    );
  }
  if (block.kind === "table") {
    const [head, ...rows] = block.rows;
    return (
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Table">
        <table className="w-full border-collapse text-sm text-ink-800 text-left">
          <thead><tr>{head.map((cell, i) => <th key={i} className="py-1 pr-2 border-b border-b-border font-semibold">{cell}</th>)}</tr></thead>
          <tbody>{rows.slice(0, SHOWN).map((row, i) => <tr key={i}>{row.map((cell, j) => <td key={j} className="py-1 pr-2 border-b border-b-border">{cell}</td>)}</tr>)}</tbody>
        </table>
      </div>
    );
  }
  const most = Math.max(...block.points.map(p => Math.abs(p.value)), 1e-9);
  return (
    <>
      {block.title && <p className="m-0 text-md font-semibold text-ink-800">{block.title}</p>}
      <ul className="m-0 p-0 list-none flex flex-col gap-1 text-sm text-ink-800">
        {block.points.slice(0, SHOWN).map((p, i) => (
          <li key={i} className="flex items-center gap-2">
            <span className="w-24 shrink-0 truncate">{p.label}</span>
            <span className="flex-1"><span className="block h-2 rounded-full bg-sap-300" style={{ width: `${Math.abs(p.value) / most * 100}%` }} /></span>
            <span>{p.value}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

const sizeOf = (block: ClovBlock) => (
  block.kind === "cards" ? block.cards.length : block.kind === "table" ? block.rows.length - 1
    : block.kind === "chart" ? block.points.length : 0
);

export function ClovBlockPreview({ block, children }: { block: ClovBlock; children: React.ReactNode }) {
  const more = sizeOf(block) - SHOWN;
  return (
    <div data-testid="clov-block" role="group" aria-label={NAMES[block.kind]} className="py-2.5 px-3 border border-border rounded-md bg-bg-subtle flex flex-col gap-2">
      <span className={LABEL}>{NAMES[block.kind]}</span>
      <Inside block={block} />
      {more > 0 && <span className={LABEL}>and {more} more</span>}
      {children}
    </div>
  );
}
