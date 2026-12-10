/**
 * The frame a feature card's recording plays in, the study guide's
 * (art/Guide, ready/GuideRecording): a panel with the app's page in it at a
 * small scale, scrolling under soft top and bottom edges. The page is the
 * app's own components on the sample semester; nothing in it can be reached
 * or clicked (inert), and the whole is one picture to a screen reader,
 * named by `label`.
 *
 * `scale` is a `zoom` class: the page is laid out at the app's own size and
 * drawn smaller, so its text stays crisp. The page moves by `--rec-y`,
 * written by useCardRecording.
 */
import type { CSSProperties, ReactNode, Ref } from 'react';
import { cn } from '@/lib/cn';

/** The window's size on its card: the study guide's. */
export const RECORDING_WINDOW = 'h-[clamp(300px,_27vw,_372px)]';

const FRAME = 'w-full max-w-[420px] overflow-hidden rounded-lg border border-moss-100 bg-bg-panel text-left shadow-md';
const WINDOW = cn(
  'relative overflow-hidden',
  '[mask-image:linear-gradient(to_bottom,transparent,black_14px,black_calc(100%_-_44px),transparent)]',
);
const PAGE = '[translate:0_calc(var(--rec-y,0)_*_-1px)] [interpolate-size:allow-keywords]';

interface Props {
  /** What the recording shows, in one sentence (its card's `picture`). */
  label: string;
  /** The page's scale: a `zoom` class, e.g. `[zoom:0.5]`. */
  scale: string;
  windowRef: Ref<HTMLDivElement>;
  pageRef: Ref<HTMLDivElement>;
  /** The window's own classes (its height, its padding). */
  className?: string;
  /** The page's own classes (e.g. motion for pieces arriving). */
  pageClassName?: string;
  style?: CSSProperties;
  children: ReactNode;
}

export function RecordingWindow({ label, scale, windowRef, pageRef, className, pageClassName, style, children }: Props) {
  return (
    <div className={FRAME}>
      <div ref={windowRef} role="img" aria-label={label} className={cn(WINDOW, RECORDING_WINDOW, 'px-4', className)} style={style}>
        <div ref={pageRef} inert className={cn(PAGE, pageClassName)}>
          <div className={scale}>{children}</div>
        </div>
      </div>
    </div>
  );
}
