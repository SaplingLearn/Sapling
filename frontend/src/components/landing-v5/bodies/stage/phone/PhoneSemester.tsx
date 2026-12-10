'use client';

/**
 * The semester map on a phone: one card per course, swiped sideways, each a
 * flat map of its concepts colored by mastery, with how many sit in each
 * tier. It stands in for the 3D constellation (kit/Constellation), which a
 * phone's narrow screen turns into a scroll scene that holds the page.
 * Nothing here pins: the page scrolls past it like any other section.
 */
import { cn } from '@/lib/cn';
import { FlatMap, TierLegend } from './FlatMap';
import { PHONE_COURSES } from './phoneCourses';
import { PHONE_CARD, PHONE_SECTION, PhoneHead } from './phoneParts';
import { SWIPE_CARD, SWIPE_ROW, useSwipeDeck } from './useSwipeDeck';

export const SEMESTER_LABEL = 'Your semester';
export const SEMESTER_TITLE = 'One map for every class';
export const SEMESTER_LINE = 'Sapling finds every concept in your notes, then colors it after each quiz.';

export function PhoneSemester({ id = 'semester', className }: { id?: string; className?: string }) {
  const { rowRef, active, goTo } = useSwipeDeck(PHONE_COURSES.length);
  return (
    <section id={id} aria-labelledby={`${id}-title`} data-testid="landing-phone-semester" className={cn(PHONE_SECTION, className)}>
      <PhoneHead id={`${id}-title`} label={SEMESTER_LABEL} title={SEMESTER_TITLE} line={SEMESTER_LINE} />

      {/* Which class: a tap moves the row to its card. */}
      <div className="mt-5 flex gap-2 overflow-x-auto px-6 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {PHONE_COURSES.map((course, i) => (
          <button
            key={course.id}
            type="button"
            aria-pressed={i === active}
            aria-controls={`${id}-cards`}
            onClick={() => goTo(i)}
            className={cn(
              'h-11 shrink-0 cursor-pointer rounded-full border px-4 font-sans text-md font-semibold [transition:background-color_var(--dur-fast)_var(--ease-out),color_var(--dur-fast)_var(--ease-out)]',
              i === active ? 'border-moss-900 bg-moss-900 text-paper-100' : 'border-moss-200 bg-bg text-moss-700',
            )}
          >
            {course.code}
          </button>
        ))}
      </div>

      <div
        ref={rowRef}
        id={`${id}-cards`}
        role="region"
        aria-roledescription="carousel"
        aria-label="Your classes"
        tabIndex={0}
        className={cn(SWIPE_ROW, 'mt-3')}
      >
        {PHONE_COURSES.map((course, i) => (
          <article
            key={course.id}
            role="group"
            aria-roledescription="slide"
            aria-label={`${i + 1} of ${PHONE_COURSES.length}: ${course.code} ${course.title}`}
            className={cn(SWIPE_CARD, PHONE_CARD, 'gap-1 py-4')}
          >
            <div className="flex items-baseline justify-between px-4">
              <h3 className="m-0 font-sans text-lg font-bold text-moss-900">{course.title}</h3>
              <span className="text-sm text-moss-500">{course.concepts.length} concepts</span>
            </div>
            <FlatMap course={course} focus={i === 0 ? 'Eigenvalues' : undefined} />
            <div className="px-4">
              <TierLegend counts={course.counts} />
            </div>
          </article>
        ))}
      </div>

      <div aria-hidden className="mt-4 flex items-center gap-2.5 px-6">
        <span className="flex gap-1.5">
          {PHONE_COURSES.map((course, i) => (
            <span
              key={course.id}
              className={cn('h-1.5 rounded-full [transition:width_var(--dur-fast)_var(--ease-out)]', i === active ? 'w-4.5 bg-moss-900' : 'w-1.5 bg-moss-200')}
            />
          ))}
        </span>
        <span className="text-md text-moss-500">Swipe for your other classes</span>
      </div>
    </section>
  );
}
