'use client';

/**
 * Beta waitlist dialog.
 *
 * A two-column card: an inset panel with the landing page's constellation
 * gathering into the knowledge graph on the left (only that and the
 * wordmark; a perks list there read as too busy), the signup on the right. The
 * address lands in `newsletter_emails`, which is the beta waitlist (admins
 * grant access from it via /api/admin/allowlist/approve), so the dialog
 * leads with the waitlist and the newsletter is the footnote. It shares its
 * pieces and its look with /pending (components/waitlist), so the dialog
 * and the page a Google sign-in lands on read as one flow.
 *
 * A departure from `Sapling Landing v5.dc.html`, which wires both beta CTAs
 * to scroll down to the newsletter section instead. Requested.
 *
 * Not built on the shared `Dialog`: that caps at 760px (`size="xl"`) and this
 * card is a two-column grid up to 1024px. The behaviour `Dialog` would have
 * brought (scroll lock, Escape, focus move, `aria-modal`) is wired
 * explicitly below instead.
 *
 * Submission goes through `useLanding`'s `subscribe`, which only reports
 * success on a 2xx and surfaces a readable message otherwise. On success
 * the dialog keeps its size and only the right column changes, to
 * `BetaSuccess` (what happens next, and a button that takes focus). It used
 * to collapse to a one-line card.
 *
 * On a phone the left panel is hidden and the graph sits small above the
 * heading instead, so the form still fits a 664px-tall screen unscrolled.
 * While an on-screen keyboard is up the dialog fits what it leaves visible
 * (useKeyboardViewport: iOS shrinks only the visual viewport, so a full-height
 * overlay would keep the field behind the keyboard), the graph steps aside,
 * and the field is scrolled into view.
 */

import { useEffect, useId, useRef, useState } from 'react';
import { SaplingWordmark } from '@/components/SaplingWordmark';
import { WaitlistConstellation } from '@/components/waitlist/WaitlistConstellation';
import { Eyebrow, PRIMARY_BUTTON, Spinner } from '@/components/waitlist/WaitlistParts';
import { useScrollLock } from '@/lib/useScrollLock';
import { useKeyboardViewport } from '@/lib/useKeyboardViewport';
import { cn } from "@/lib/cn";

import { BetaSuccess } from './BetaSuccess';

export function BetaModal({
  open,
  email,
  subscribed,
  subscribing,
  error,
  onEmail,
  onSubscribe,
  onClose,
}: {
  open: boolean;
  email: string;
  subscribed: boolean;
  subscribing: boolean;
  error: string | null;
  onEmail: (v: string) => void;
  onSubscribe: () => void;
  onClose: () => void;
}) {
  const [closing, setClosing] = useState(false);
  const [localError, setLocalError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const doneRef = useRef<HTMLButtonElement>(null);
  const labelId = useId();

  useScrollLock(open);
  const kb = useKeyboardViewport();

  // The keyboard came up (or resized) over the field: bring the field back
  // into the dialog's visible part, which now ends where the keyboard starts.
  useEffect(() => {
    const input = inputRef.current;
    if (!open || !kb.keyboard || !input || document.activeElement !== input) return;
    input.scrollIntoView({ block: 'nearest' });
  }, [open, kb.keyboard, kb.height]);

  // play the exit animation before unmounting, and never close mid-request
  const dismiss = () => {
    if (subscribing) return;
    setClosing(true);
    setTimeout(() => { setClosing(false); setLocalError(''); onClose(); }, 200);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') dismiss(); };
    document.addEventListener('keydown', onKey);
    // the form's input, or once they are on the list the success panel's button
    const t = setTimeout(() => (subscribed ? doneRef.current : inputRef.current)?.focus(), 60);
    return () => { document.removeEventListener('keydown', onKey); clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, subscribing, subscribed]);

  if (!open) return null;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = email.trim();
    const [local, domain] = trimmed.split('@');
    if (!local || !domain || !domain.includes('.')) {
      setLocalError('Enter a valid email, like you@example.com');
      return;
    }
    setLocalError('');
    onSubscribe();
  };

  return (
    <div
      className={cn(`fixed inset-0 z-[100] flex items-center justify-center p-4 max-sm:p-3 ${closing ? 'modal-backdrop-out' : 'modal-backdrop-in'}`, "[background:rgba(12,18,26,0.55)] backdrop-blur-sm")}
      // Over only what the keyboard leaves visible, not the whole window.
      style={kb.keyboard ? { top: kb.top, height: kb.height, bottom: 'auto' } : undefined}
      onClick={dismiss}
    >
      <div
        style={kb.keyboard ? { maxHeight: kb.height - 24 } : undefined}
        className={cn(
          'ld-betacard relative grid w-full max-w-5xl gap-2 overflow-y-auto overscroll-contain rounded-xl border border-white bg-white p-2 shadow-lg sm:grid-cols-[1fr_1.05fr]',
          'max-h-[calc(100dvh-32px)] max-sm:max-h-[calc(100dvh-24px)]',
          closing ? 'modal-card-out' : 'modal-card-in',
        )}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelId}
      >
        <button
          onClick={dismiss}
          aria-label="Close dialog"
          className="ld-betaclose absolute top-4 right-4 z-10 flex size-9 items-center justify-center rounded-full border border-moss-100 bg-white text-moss-500 cursor-pointer transition-colors duration-200 hover:text-moss-900"
        >
          <svg viewBox="0 0 16 16" aria-hidden="true" className="size-4">
            <path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        </button>

        {/* ── left: the knowledge graph, and nothing else (tablet and up) ── */}
        <aside className="ld-beta-left hidden min-h-96 flex-col overflow-hidden rounded-lg bg-leaf-50 pt-7 sm:flex">
          <SaplingWordmark width={84} className="mx-7" />
          <WaitlistConstellation className="flex-1" />
        </aside>

        {/* ── right: the waitlist form, or once on the list what happens next ── */}
        <div className="ld-beta-right flex flex-col justify-center px-5 pt-5 pb-5 sm:px-10 sm:py-12">
          {subscribed ? (
            <BetaSuccess ref={doneRef} labelId={labelId} email={email} onClose={dismiss} />
          ) : (
            <BetaForm
              labelId={labelId}
              inputRef={inputRef}
              email={email}
              keyboard={kb.keyboard}
              subscribing={subscribing}
              error={localError || error}
              onEmail={(v) => { onEmail(v); setLocalError(''); }}
              onSubmit={submit}
            />
          )}
        </div>
      </div>
    </div>
  );
}

/** The form column: the pitch, the address and the button. */
function BetaForm({
  labelId,
  inputRef,
  email,
  keyboard,
  subscribing,
  error,
  onEmail,
  onSubmit,
}: {
  labelId: string;
  inputRef: React.RefObject<HTMLInputElement | null>;
  email: string;
  /** An on-screen keyboard is up: the graph steps aside for the field. */
  keyboard: boolean;
  subscribing: boolean;
  error: string | null;
  onEmail: (v: string) => void;
  onSubmit: (e: React.FormEvent) => void;
}) {
  const inputId = useId();
  const errorId = useId();
  return (
    <div className={cn('flex flex-col', keyboard ? 'gap-3' : 'gap-5')}>
      {!keyboard && <WaitlistConstellation className="aspect-[2/1] rounded-md bg-leaf-50 sm:hidden" />}
      <Eyebrow>Sapling beta</Eyebrow>
      <div className="flex flex-col gap-3">
        <h1 id={labelId} className="ld-beta-title m-0 font-display text-5xl font-semibold leading-tight tracking-tight text-moss-900 sm:text-6xl">
          Join the waitlist
        </h1>
        <p className="m-0 text-lg leading-relaxed text-moss-700">
          Leave your email and we&apos;ll let you in when your spot opens.
        </p>
      </div>

      <form onSubmit={onSubmit} noValidate className="ld-beta-form flex flex-col gap-3 pt-3 sm:pt-5">
        <label htmlFor={inputId} className="text-sm font-semibold text-moss-700">
          Email address
        </label>
        <div>
          <input
            id={inputId}
            ref={inputRef}
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            disabled={subscribing}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            onChange={(e) => onEmail(e.target.value)}
            className={cn(
              'ld-betainput box-border h-12 w-full rounded-lg border bg-white px-4 font-sans text-base text-moss-900 shadow-sm outline-none',
              'placeholder:text-moss-400 transition-[border-color,box-shadow] duration-200 disabled:bg-moss-50 disabled:text-moss-700',
              error
                ? 'border-err focus:border-err focus:shadow-[0_0_0_4px_var(--color-err-soft)]'
                : 'border-moss-200 focus:border-leaf-500 focus:shadow-[0_0_0_4px_var(--color-leaf-100)]',
            )}
          />
          {error && (
            <p id={errorId} role="alert" className="mt-2 mb-0 flex items-center gap-1.5 text-md font-medium text-err">
              <svg viewBox="0 0 16 16" aria-hidden="true" className="size-4 shrink-0">
                <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
                <path d="M8 4.8v3.6M8 10.8v.2" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
              {error}
            </p>
          )}
        </div>
        <button type="submit" disabled={subscribing} aria-busy={subscribing} className={cn('ld-betasubmit', PRIMARY_BUTTON)}>
          {subscribing && <Spinner className="size-4" />}
          {subscribing ? 'Joining…' : 'Join the waitlist'}
        </button>
        <p className="m-0 text-center text-sm text-moss-500">
          You&apos;ll also get our occasional newsletter while you wait.
        </p>
      </form>
    </div>
  );
}
