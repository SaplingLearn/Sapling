/** The found words of one page, marked over its picture. */
import React from "react";

import { cn } from "@/lib/cn";

import styles from "./FindMarks.module.css";
import type { Find } from "./useFind";

const pct = (n: number) => `${n * 100}%`;

export function FindMarks({ find, page }: { find: Find; page: number }) {
  return find.hits.map((hit, i) => hit.page === page && hit.boxes.map((b, line) => (
    <span
      key={`${i}-${line}`}
      aria-hidden
      data-testid="original-find-mark"
      data-now={i === find.at || undefined}
      className={cn(styles.mark, i === find.at && styles.now)}
      style={{ left: pct(b.x), top: pct(b.y), width: pct(b.w), height: pct(b.h) }}
    />
  )));
}
