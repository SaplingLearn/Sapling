import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef } from 'react';
import { useStageGuide } from '../../ready/GuideLayer';

/** The guide's window on its card, and the reader's scale in it. */
const GUIDE_WINDOW = 'h-[clamp(300px,_27vw,_372px)] px-4';
const GUIDE_SCALE = '[zoom:0.5]';

const GuideRecording = dynamic(() => import('../../ready/GuideRecording').then((m) => m.GuideRecording), {
  ssr: false,
  loading: () => <div className={GUIDE_WINDOW} />,
});

/** The Exam 2 study guide itself, in the app's own reader (owner,
 *  2026-12-09: the card shows the actual study guide): the recording the
 *  page already has of it (ready/GuideRecording), which scrolls to the
 *  weakest section, plays its worked example and answers its check. It
 *  plays while its card is at the front and waits at the guide's top
 *  otherwise (the recording's own `data-rec` switch). */
export function Guide({ playing }: { playing: boolean }) {
  const guide = useStageGuide();
  // The recording's window, once its chunk is in; told as it arrives and
  // whenever the card comes to the front or leaves it.
  const pane = useRef<HTMLDivElement | null>(null);
  const wanted = useRef(playing);
  const tell = () => {
    if (pane.current) pane.current.dataset.rec = wanted.current ? 'on' : 'off';
  };
  const hand = useCallback((el: HTMLDivElement | null) => {
    pane.current = el;
    tell();
  }, []);
  useEffect(() => {
    wanted.current = playing;
    tell();
  }, [playing]);
  return (
    <div className="w-full max-w-[420px] overflow-hidden rounded-lg border border-moss-100 bg-bg-panel text-left shadow-md">
      <GuideRecording guide={guide} rootRef={hand} className={GUIDE_WINDOW} scale={GUIDE_SCALE} />
    </div>
  );
}
