'use client';

/**
 * The panel for a concept with no recorded session (a click on any other
 * concept on the graph): where it stands, what it builds on and leads to,
 * read off the sample semester's own graph, and the honest reason there is
 * nothing to replay. Never a dead end: one button goes back to the last
 * concept that has a session (the workspace then hands focus to its chip,
 * since this pane goes with the button).
 */
import { Button } from '@/components/ui';
import { TIER_LABEL, type MasteryTier } from '@/lib/graph/nodeStyle';
import { courseOf, neighboursOf, nodeOf } from '@/lib/landing/bodies/play/concepts';
import { TierMark } from './TierMark';

function Row({ term, value }: { term: string; value: string }) {
  return (
    <>
      <dt className="text-text-dim">{term}</dt>
      <dd className="m-0 text-text">{value}</dd>
    </>
  );
}

export function OtherPane({ id, back }: { id: string; back: { name: string; go: () => void } }) {
  const node = nodeOf(id);
  const course = courseOf(node.course_id);
  const tier = node.mastery_tier as MasteryTier;
  const { buildsOn, leadsTo } = neighboursOf(id);
  return (
    <div className="flex flex-1 flex-col items-start justify-center gap-6 px-6 py-8 max-sm:px-4" data-testid="landing-play-other">
      <div className="flex items-center gap-3">
        <TierMark size={34} mastery={node.mastery_score} tier={tier} nodeId={node.id} />
        <div>
          <h3 className="h-serif m-0 text-[22px] text-text">{node.name}</h3>
          <p className="m-0 text-md text-text-dim">{course.code}, {course.title}</p>
        </div>
      </div>
      <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 text-base">
        <Row term="Mastery" value={`${TIER_LABEL[tier]}, ${Math.round(node.mastery_score * 100)}%`} />
        {buildsOn.length > 0 && <Row term="Builds on" value={buildsOn.join(', ')} />}
        {leadsTo.length > 0 && <Row term="Leads to" value={leadsTo.join(', ')} />}
      </dl>
      <p className="m-0 max-w-[42ch] text-base leading-[1.6] text-text-dim">
        There is no recorded session for this one. With your own course materials, Sapling teaches and quizzes every concept on your graph.
      </p>
      <Button onClick={back.go}>Back to {back.name}</Button>
    </div>
  );
}
