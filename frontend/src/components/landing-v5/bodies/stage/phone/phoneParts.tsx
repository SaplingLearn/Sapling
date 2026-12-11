/**
 * What the phone sections share: their heading block and their card surface.
 */
import { D2, ENTER, Entrance, LABEL, SENTENCE, fitOneLine } from '../../../kit';
import { cn } from '@/lib/cn';

/** A phone section's room: the page's margin and its own air. */
export const PHONE_SECTION = 'relative py-[clamp(56px,_9vh,_88px)]';

/** A card in a swipe row. */
export const PHONE_CARD = 'flex flex-col rounded-xl border border-border bg-bg shadow-sm';

export function PhoneHead({ id, label, title, line }: { id: string; label: string; title: string; line: string }) {
  return (
    <Entrance className="flex flex-col gap-2.5 px-6">
      <p className={cn(LABEL, ENTER.label)}>{label}</p>
      <h2 id={id} ref={fitOneLine} className={cn(D2, ENTER.statement)}>
        {title}
      </h2>
      <p className={cn(SENTENCE, ENTER.sentence)}>{line}</p>
    </Entrance>
  );
}
