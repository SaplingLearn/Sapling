'use client';

/**
 * Everything between the hero and the footer, as one of the bodies being
 * compared (registry.ts). 'now', the shipped stacked page, is imported as it
 * always was, so the default page renders on the server exactly as before;
 * the others are fetched only when picked. While comparing (development, or
 * a `?body=` link) the prototype picker stands at the foot of the screen
 * once the hero has scrolled away, and only then answers the number keys
 * (the split hero's own picker has them while the hero is on screen).
 */
import dynamic from 'next/dynamic';
import { Fragment, type ComponentType } from 'react';
import { usePastHero } from '../hero/hooks';
import { ProtoPicker } from '../proto/ProtoPicker';
import { StackSections } from '../stack/StackSections';
import { BODIES, type BodyKey, type BodyProps } from './registry';
import { useBody } from './useBody';

/** Holds a screen while a body's chunk arrives, so the footer does not rise
 *  into the hero's place and fall again. */
function Pending() {
  return <div aria-hidden className="min-h-svh" />;
}

const LAZY: Record<Exclude<BodyKey, 'now'>, ComponentType<BodyProps>> = {
  thread: dynamic(() => import('./thread/Body').then((m) => m.Body), { loading: Pending }),
  stage: dynamic(() => import('./stage/Body').then((m) => m.Body), { loading: Pending }),
  week: dynamic(() => import('./week/Body').then((m) => m.Body), { loading: Pending }),
  play: dynamic(() => import('./play/Body').then((m) => m.Body), { loading: Pending }),
  kit: dynamic(() => import('../kit/Specimen').then((m) => m.Body), { loading: Pending }),
};

function BodyPicker({ index, onPick, onReplay }: { index: number; onPick: (i: number) => void; onReplay: () => void }) {
  const pastHero = usePastHero();
  if (!pastHero) return null;
  return <ProtoPicker items={BODIES} index={index} onPick={onPick} onReplay={onReplay} position="bottom" />;
}

export function LandingBody({
  onBeta,
  ctaLabel,
  openAccess,
}: {
  onBeta: () => void;
  /** The page's beta label: 'now' shows it as it always has. */
  ctaLabel: string;
  /** With open access on, the new bodies say the page's "Sign up" too;
   *  otherwise their own sentence-case "Join the beta". */
  openAccess: boolean;
}) {
  const { body, pick, asked, mount, replay } = useBody();
  const comparing = asked || process.env.NODE_ENV === 'development';
  const Body = body === 'now' ? null : LAZY[body];

  return (
    <>
      <Fragment key={`${body}-${mount}`}>
        {Body ? (
          <Body onBeta={onBeta} ctaLabel={openAccess ? ctaLabel : undefined} />
        ) : (
          <StackSections onBeta={onBeta} ctaLabel={ctaLabel} />
        )}
      </Fragment>
      {comparing && (
        <BodyPicker
          index={Math.max(0, BODIES.findIndex((b) => b.key === body))}
          onPick={(i) => pick(BODIES[i].key)}
          onReplay={replay}
        />
      )}
    </>
  );
}
