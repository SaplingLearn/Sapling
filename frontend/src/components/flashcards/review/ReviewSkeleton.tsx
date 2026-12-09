import React from "react";

import { SkeletonBlock as B } from "../../SkeletonBlock";
import rv from "./review.module.css";
import s from "./ReviewSkeleton.module.css";

/**
 * The review stage while its deck loads (Flashcards.tsx `Arriving`): the same
 * column as Review.tsx, block for block — "Card N of M" and the tally over
 * the segment strip, the 320px card, the three rating buttons the card's
 * width, the keyboard hint and Delete card — so the first card lands where
 * its placeholder was. Built on review.module.css's own classes.
 */
export function ReviewSkeleton() {
  return (
    <div
      className={rv.stage}
      role="status"
      aria-busy="true"
      aria-label="Loading your cards"
      data-testid="flashcards-review-skeleton"
    >
      <div className={rv.column}>
        <div className={rv.meta}>
          <B className={s.count} />
          <span className={rv.tally}>
            {Array.from({ length: 3 }, (_, i) => (
              <span key={i} className={rv.tallyItem}>
                <B className={s.dot} />
                <B className={s.tallyNum} />
              </span>
            ))}
          </span>
        </div>
        {/* The segment strip (its padding is the current segment's outline
            room), as one segment until the deck's size is known. */}
        <div className={rv.segments}>
          <span className={rv.segment} />
        </div>
      </div>

      <div className={`${rv.column} ${rv.face}`}>
        <div className={rv.faceHead}>
          <B className={s.topic} />
        </div>
        <B className={s.question} />
        <B className={s.questionEnd} />
        <B className={s.hint} />
      </div>

      <div className={rv.rates}>
        {Array.from({ length: 3 }, (_, i) => (
          <B key={i} className={s.rate} />
        ))}
      </div>

      <div className={rv.foot}>
        <B className={s.keys} />
        <B className={s.delete} />
      </div>
    </div>
  );
}
