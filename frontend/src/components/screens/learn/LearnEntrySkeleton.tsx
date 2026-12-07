import React from "react";
import { AIDisclaimerChip } from "../../chat/AIDisclaimerChip";
import { FullHeightScreen } from "../../FullHeightScreen";
import { SkeletonBlock as B } from "../../SkeletonBlock";
import { TopBar } from "../../TopBar";
import l from "../Learn.module.css";
import k from "./LearnEntrySkeleton.module.css";

/**
 * The legacy tutor's entry screen while it loads (Learn.tsx, the tree a
 * student without the learning loop gets): its own top bar, then the start
 * card beside Recent sessions, drawn from Learn.module.css. The field labels
 * never change, so they are drawn; the fields and rows are blocks. The two
 * columns stack below 768px with a media query (the screen uses `useIsMobile`).
 */
export function LearnEntrySkeleton() {
  return (
    <FullHeightScreen>
      <TopBar
        title="Start a session"
        subtitle="Pick a topic. Sapling will adapt to your chosen mode."
        actions={<AIDisclaimerChip />}
      />
      <div
        className={`${l.entryGrid} ${k.grid}`}
        role="status"
        aria-busy="true"
        aria-label="Loading the tutor"
        data-testid="learn-entry-skeleton"
      >
        <div className={`card ${l.entryCard}`} aria-hidden>
          <div className={`label-micro ${l.fieldLabel}`}>Course (optional)</div>
          <B className={k.field} />
          <div className={`label-micro ${l.fieldLabel}`}>Topic</div>
          <B className={k.field} />
          <div className={`label-micro ${l.fieldLabel}`}>Mode</div>
          <div className={l.modeField}>
            <B className={k.toggle} />
          </div>
          <div className={l.entryActions}>
            <B className={k.shared} />
            <B className={k.start} />
          </div>
        </div>
        <div className={`card ${l.recentCard}`} aria-hidden>
          <div className={`label-micro ${l.recentLabel}`}>Recent sessions</div>
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className={l.sessionRow}>
              <div className={l.sessionResume}>
                <B className={k.topic} />
                <B className={k.meta} />
              </div>
              <B className={k.rowAction} />
            </div>
          ))}
        </div>
      </div>
    </FullHeightScreen>
  );
}
