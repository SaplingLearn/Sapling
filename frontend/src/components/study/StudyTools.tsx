"use client";
/**
 * The hub's study tools: Quiz and Flashcards side by side, the Study guide
 * under them at full width. This is the one place the hub lays the three out,
 * so the richer boxes (./tiles/ModeTile.tsx and ./tiles/GuideTile.tsx, built
 * on their own branch) are wired in here and nowhere else.
 *
 * For now each box is one link to its tool's home (useToolNav's `toolHome`:
 * Quiz and Flashcards on this course, the Study Guides home), leaving through
 * the hub's fade. Quiz is left out while `hide_quiz` hides it (#620), and
 * Flashcards then takes the row.
 *
 * Props:
 *   nav          the hub's tool nav (useToolNav): where each tool lives, and
 *                the fade the hub plays on its way there.
 *   quizShown    false while hide_quiz is on.
 *   courseLabel  the course's short name ("CS101"), for the boxes' lines.
 */
import React from "react";
import { HandoffLink } from "@/components/ui/HandoffLink";
import { cn } from "@/lib/cn";
import { Glyph, TOOL, shownTools } from "./hubUi";
import type { ToolKey, ToolNav } from "./useToolNav";

export interface StudyToolsProps {
  nav: Pick<ToolNav, "toolHome" | "leaveTo">;
  quizShown: boolean;
  courseLabel: string;
}

/** What each box says under its name. */
const LINE: Record<ToolKey, (course: string) => string> = {
  quiz: course => `Practice quizzes on ${course}`,
  cards: course => `Review and make cards for ${course}`,
  guide: () => "Your study guides for every class",
};

function ToolBox({ tool, courseLabel, nav, tall = false }: { tool: ToolKey; courseLabel: string; nav: StudyToolsProps["nav"]; tall?: boolean }) {
  const { title, icon, bg, fg } = TOOL[tool];
  return (
    <HandoffLink variant="plain" href={nav.toolHome(tool)} onNavigate={nav.leaveTo} testId={`study-tool-${tool}`}
      className={cn("flex min-w-0 flex-col gap-2 rounded-lg border border-border bg-bg-panel p-4 text-text no-underline transition-colors duration-(--dur-fast) hover:bg-bg-subtle",
        tall && "min-h-32")}>
      <span className="flex items-center gap-2">
        {/* Runtime: the tool's own tint (hubUi TOOL). */}
        <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-sm" style={{ background: bg, color: fg }}>
          <Glyph name={icon} size={14} />
        </span>
        <span className="text-base font-semibold">{title}</span>
      </span>
      <span className="text-sm text-text-dim">{LINE[tool](courseLabel)}</span>
    </HandoffLink>
  );
}

export function StudyTools({ nav, quizShown, courseLabel }: StudyToolsProps) {
  const modes = shownTools([{ key: "quiz" as const }, { key: "cards" as const }], quizShown);
  return (
    // Its own container: the two boxes sit side by side once IT is wide enough.
    <nav aria-label="Study tools" className="@container/tools flex min-w-0 flex-col gap-3">
      <div className={cn("grid gap-3", modes.length > 1 && "@lg/tools:grid-cols-2")}>
        {modes.map(m => <ToolBox key={m.key} tool={m.key} courseLabel={courseLabel} nav={nav} />)}
      </div>
      <ToolBox tool="guide" courseLabel={courseLabel} nav={nav} tall />
    </nav>
  );
}
