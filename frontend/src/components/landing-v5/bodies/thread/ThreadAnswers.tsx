'use client';

/**
 * The questions a student asks first, answers closed until asked for: the
 * kit's Answers (cheating, the AI being wrong, ChatGPT, their files, from
 * the page's FAQ, lib/landing/content), with these differences:
 *
 *   - "Isn’t using AI to study just cheating?" is answered without "Sapling
 *     never hands you the answer", which this page's own replay ("It is:
 *     λ = 2") and quiz review ("the answer is B") contradict. What is true:
 *     the tutor is told never to do graded work (backend agents/chat_tutor
 *     `_ACADEMIC_INTEGRITY`: no final answer to homework, problem sets or
 *     take-home exams; hints, questions and analogous worked examples
 *     instead), and a quiz marks an answer only once it is given.
 *   - "What happens to my notes and documents?" says that course material a
 *     student uploads can also ground classmates' tutor in the same course
 *     unless they turn shared course context off (backend services/
 *     chunk_visibility: only `course_material` is ever shared, the uploader's
 *     `share_class_context`, on by default), which "used only to build your
 *     graph and study materials" leaves out.
 *
 *   - "What if the AI gets something wrong?" is answered with what the app
 *     does. The FAQ's answer ends "Flag it in one click and the tutor
 *     corrects course", which the tutor does not have: its panel's actions
 *     are a hint, "I'm confused" and skip; the one-click flag is the quiz's
 *     "This question is confusing"; reporting an issue lives in the app's
 *     shell. The answer here says what is true: the tutor searches the
 *     student's course materials before it explains (backend agents/
 *     chat_tutor), every quiz question comes with its explanation, and the
 *     student can say they are confused or report an issue.
 *   - It hangs from the page's spine like the chapters above it: the
 *     statement in the copy column, the answers from the spine's line.
 *
 * Kit workaround: once the FAQ's answer is corrected at its source
 * (kitIssues), this is the kit's Answers again, with a layout prop.
 */
import Link from 'next/link';
import { useState } from 'react';
import { cn } from '@/lib/cn';
import { FAQS, type Faq } from '@/lib/landing/content';
import { LandingSection, SENTENCE } from '../../kit';

/** The FAQ's first question, answered with what the app does. */
export const CHEATING: Faq = {
  q: FAQS[0].q,
  a: 'No. The tutor explains concepts and works examples with you, but it won’t hand over the answer to your homework, a problem set or a take-home exam: there it gives hints and asks questions instead. A quiz shows its answer only after you have given yours. The work, and the learning, is still yours.',
};

/** The FAQ's fifth question, with class sharing said. */
export const FILES: Faq = {
  q: FAQS[4].q,
  a: 'They stay yours. Uploads, notes and messages are encrypted at rest (AES-256), and never sold or used to train outside models. Course material you upload, like lecture slides, can also help the tutor answer classmates in the same course, unless you turn shared course context off; your own work and personal notes stay private. Delete a document and its data goes with it.',
};

/** The FAQ's eighth question, answered with what the app does. */
export const AI_WRONG: Faq = {
  q: FAQS[7].q,
  a: 'It can. That is why the tutor searches your course materials before it explains, and why every quiz question comes with its explanation. You stay the judge: tell the tutor you’re confused, or report an issue in the app.',
};

/** Cheating, the AI being wrong, ChatGPT, your files. */
export const THREAD_FAQS: readonly Faq[] = [CHEATING, AI_WRONG, FAQS[2], FILES];

/** The app's spelling of the mode, and the page's curly apostrophe,
 *  wherever the FAQ's copy says otherwise. */
const appSpelling = (text: string) => text.replace(/TeachBack/g, 'Teach-back').replace(/(\w)'(\w)/g, '$1’$2');

/** A question: the sentence's size in the UI face, semibold, so four
 *  questions never read as four more statements, and the display face
 *  keeps its three sizes (D1, D3 and the page's MARK). */
const QUESTION = 'font-sans text-[length:clamp(16px,_1.25vw,_19px)] font-semibold leading-[1.4] [transition:color_var(--dur)_var(--ease-out)]';

function Accordion({ faqs, id }: { faqs: readonly Faq[]; id: string }) {
  const [open, setOpen] = useState(-1);
  return (
    <div className="w-full border-t border-moss-200">
      {faqs.map((faq, i) => {
        const on = open === i;
        return (
          <div key={faq.q} className="border-b border-moss-200">
            <h3 className="m-0">
              <button
                type="button"
                aria-expanded={on}
                aria-controls={`${id}-answer-${i}`}
                data-testid={`landing-faq-${i}`}
                onClick={() => setOpen(on ? -1 : i)}
                className="group flex min-h-16 w-full cursor-pointer items-center justify-between gap-5 border-0 bg-transparent px-1 py-5 text-left"
              >
                <span className={cn(QUESTION, on ? 'text-brand-forest' : 'text-moss-900')}>{faq.q}</span>
                <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-moss-200 [transition:rotate_var(--dur-slow)_var(--ease-out),_background-color_var(--dur)_ease]', on ? 'rotate-45 bg-leaf-50' : 'bg-transparent group-hover:bg-leaf-50')}>
                  <svg aria-hidden width="14" height="14" viewBox="0 0 24 24" fill="none" className="stroke-brand-forest" strokeWidth="2" strokeLinecap="round">
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                </span>
              </button>
            </h3>
            <div
              id={`${id}-answer-${i}`}
              aria-hidden={!on}
              className={cn('grid [transition:grid-template-rows_450ms_var(--ease-out),_opacity_350ms_ease]', on ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0')}
            >
              <div className="overflow-hidden">
                <p className={cn(SENTENCE, 'max-w-[62ch] pb-7 pl-1 pr-12 leading-[1.65]')}>{appSpelling(faq.a)}</p>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function ThreadAnswers({ id = 'answers', className }: { id?: string; className?: string }) {
  return (
    <LandingSection
      id={id}
      label="Questions"
      statement={'It teaches.\nIt won’t do your homework.'}
      layout="piece-right"
      spacing="tight"
      entrance={false}
      className={className}
      pieceClassName="flex flex-col items-start gap-6"
    >
      <Accordion faqs={THREAD_FAQS} id={id} />
      <Link href="/faq" className="inline-flex min-h-11 items-center text-lg font-semibold text-brand-forest underline underline-offset-4">
        Read the full FAQ
      </Link>
    </LandingSection>
  );
}
