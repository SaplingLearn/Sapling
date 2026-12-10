// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GradeCompositionBar } from '@/components/screens/Gradebook/Course';
import { GRADES_AFTER, GRADES_BEFORE, GRADES_FINAL_ID, GRADES_FINAL_TRY } from '@/lib/landing/features/grades';
import type { GradebookCourse, GradedAssignment } from '@/lib/types';
import { GRADES_LABEL, GradesRecording } from './GradesRecording';
import { graded, predict } from './model';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the Grades recording', () => {
  it('is one picture, named, that nothing in can be reached', () => {
    render(<GradesRecording playing={false} />);
    const picture = screen.getByRole('img', { name: GRADES_LABEL });
    expect(picture.querySelector('[inert]')).not.toBeNull();
  });

  it('stands at its first frame: the course before the sync', () => {
    const { container } = render(<GradesRecording playing={false} />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Linear Algebra');
    expect(container.textContent).toContain('B+');
    expect(container.textContent).toContain(`${graded(GRADES_BEFORE).percent!.toFixed(1)}%`);
    expect(screen.getByRole('button', { name: 'Sync Gradescope' })).toBeTruthy();
    expect(screen.getByText('Predict your grade')).toBeTruthy();
    expect(screen.getByText('Graded work')).toBeTruthy();
    // Exam 1 is the sync's; Exam 2 is the syllabus's, still ungraded.
    expect(screen.queryByText('Exam 1')).toBeNull();
    expect(screen.getAllByText('Exam 2').length).toBeGreaterThan(0);
    expect(container.querySelector('[data-testid="gradebook-predicted"]')).toBeNull();
  });

  it('reads nothing from this device and asks the network for nothing', () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const get = vi.spyOn(Storage.prototype, 'getItem');
    const set = vi.spyOn(Storage.prototype, 'setItem');
    render(<GradesRecording playing />);
    expect(fetch).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
  });
});

/** The composition bar's categories, left to right. */
function barOrder(course: GradebookCourse, assignments: GradedAssignment[]) {
  const { container, unmount } = render(
    <GradeCompositionBar categories={course.categories} assignments={assignments} letterScale={course.letter_scale} currentPercent={null} policyActions={null} onSegmentClick={() => {}} />,
  );
  const names = [...container.querySelectorAll('button[title*="ump to"]')].map((b) => b.textContent?.replace(/\d.*$/, '').trim());
  unmount();
  return names;
}

describe('the composition bar through the story', () => {
  it('keeps its categories in place as the sync and the prediction fill them', () => {
    const tried = new Map([[GRADES_FINAL_ID, { earned: GRADES_FINAL_TRY, possible: 100, curveClassMean: null, curveClassSd: null }]]);
    const before = barOrder(GRADES_BEFORE, GRADES_BEFORE.assignments);
    expect(before).toEqual(['Problem sets', 'Quizzes', 'Midterms', 'Final']);
    expect(barOrder(GRADES_AFTER, GRADES_AFTER.assignments)).toEqual(before);
    // Every score the drag passes through, not only where it ends.
    for (const earned of [50, 70, 85, GRADES_FINAL_TRY]) {
      const at = new Map([[GRADES_FINAL_ID, { ...tried.get(GRADES_FINAL_ID)!, earned }]]);
      expect(barOrder(GRADES_AFTER, predict(GRADES_AFTER, at)!.assignments)).toEqual(before);
    }
  });
});
