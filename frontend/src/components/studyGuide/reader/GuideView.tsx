"use client";
import type { Feedback, GuideDetail } from "@/lib/studyGuide/types";

import { useBlockRegenerate } from "./blocks/useBlockRegenerate";
import { FeedbackRow } from "./FeedbackRow";
import { GenerationBanner, GenerationError } from "./GenerationBanner";
import { GuideHeader } from "./GuideHeader";
import { ArticleSkeleton } from "./GuideReaderSkeleton";
import { Rail } from "./rail/Rail";
import s from "./reader.module.css";
import { ReaderProvider, type Reader } from "./ReaderContext";
import { daysUntil, sectionPhases, type SectionPhase, type ViewMode } from "./readerModel";
import { SectionView } from "./SectionView";
import { Sources } from "./Sources";
import { Takeaways } from "./Takeaways";
import { useGeneration } from "./useGeneration";
import type { GuideUpdate } from "./useGuide";
import { useTutorHandoff } from "./useTutorHandoff";
import { useToolSettle } from "@/lib/toolArrival";

export interface GuideViewProps {
  userId: string;
  guide: GuideDetail;
  mode: ViewMode;
  today: Date;
  update: GuideUpdate;
  onToggleRead: (sectionId: string) => void;
  onSave: () => void;
  onFeedback: (feedback: Feedback) => void;
  /** Inside the Tutor's artifacts pane (GuideReader's `embedded`). */
  embedded?: boolean;
  /** Beside a chat: "Ask tutor" sends the question there (the student stays
   *  in their session) instead of starting a new session and opening it. */
  onAsk?: (message: string) => void;
}

interface ArticleProps extends Pick<GuideViewProps, "guide" | "onToggleRead" | "onSave" | "onFeedback"> {
  phases: Record<string, SectionPhase>;
  days: number | null;
  generating: boolean;
  onRegenerate: () => void;
  /** Writes what is still missing (a section that failed). */
  onResume: () => void;
}

function Article({ guide, phases, days, generating, onToggleRead, onSave, onFeedback, onRegenerate, onResume }: ArticleProps) {
  const { content } = guide;
  // A new guide has nothing to show until its outline arrives.
  if (generating && content.sections.length === 0) return <ArticleSkeleton />;
  return (
    <article className={s.article}>
      <GuideHeader guide={guide} days={days} onSave={onSave} onRegenerate={onRegenerate} />
      <Takeaways takeaways={content.takeaways} generating={generating} />
      {content.sections.map((section, i) => (
        <SectionView
          key={section.id}
          section={section}
          index={i}
          phase={phases[section.id]}
          read={guide.read_sections.includes(section.id)}
          onToggleRead={() => onToggleRead(section.id)}
          onRetry={onResume}
        />
      ))}
      <Sources sources={content.sources} />
      {!generating && <FeedbackRow feedback={guide.feedback} onFeedback={onFeedback} />}
    </article>
  );
}

/** A loaded guide: the article, the rail, and the generation that fills them. */
export function GuideView({ userId, guide, mode, today, update, onToggleRead, onSave, onFeedback, embedded = false, onAsk }: GuideViewProps) {
  const generation = useGeneration(userId, guide.id, guide.status, update, { quiet: embedded });
  const block = useBlockRegenerate(userId, guide.id, update);
  const tutor = useTutorHandoff(userId, guide.course_id);
  const generating = generation.active;
  const { failure } = generation;
  const retry = failure?.retry ?? null;
  const phases = sectionPhases(guide.content.sections, generating, generation.tried);
  const days = daysUntil(guide.due_date, today);
  const reader: Reader = {
    userId, guide, mode, generating, update,
    rewriting: block.rewriting,
    regenerateBlock: block.regenerate,
    askTutor: onAsk ? async (_topic, message) => onAsk(message) : tutor.ask,
    tutorBusy: onAsk ? false : tutor.busy,
    embedded,
  };
  // A generation that ended with nothing written leaves no guide to draw:
  // the error and its Retry are the page.
  const nothingWritten = failure !== null && guide.content.sections.length === 0;
  // `tool-enter` when it is the page's first paint; handed off from the Study
  // hub, the reader page is already arriving with its outline, so the guide
  // takes over from that outline with nothing, or the light fade once the
  // arrival has played (lib/toolArrival.ts).
  const settle = useToolSettle("tool-enter");

  return (
    <ReaderProvider value={reader}>
      {tutor.crisisDialog}
      {failure && (
        <GenerationError
          message={failure.message}
          onRetry={retry ? () => generation.start(retry) : undefined}
          onDismiss={failure.dismissible ? generation.dismiss : undefined}
          busy={block.rewriting !== null}
        />
      )}
      {!nothingWritten && (
        <div className={`${s.shell} ${settle}`}>
          {generating && <GenerationBanner label={generation.label} step={generation.step} />}
          <div className={s.layout}>
            <Article
              guide={guide}
              phases={phases}
              days={days}
              generating={generating}
              onToggleRead={onToggleRead}
              onSave={onSave}
              onFeedback={onFeedback}
              onRegenerate={() => generation.start("regenerate")}
              onResume={() => generation.start("resume")}
            />
            <Rail
              phases={phases}
              days={days}
              updated={generation.updated}
              onToggleRead={onToggleRead}
              onUpdate={() => generation.start("update")}
            />
          </div>
        </div>
      )}
    </ReaderProvider>
  );
}
