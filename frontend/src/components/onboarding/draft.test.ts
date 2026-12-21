// @vitest-environment jsdom
/**
 * What a stored draft resumes as. The Terms and Privacy answers are never
 * stored: a resumed draft agrees to them again, so what Finish sends is always
 * the text this page showed. And a draft from the flow before the studies
 * screen (nine screens, six chapters) is renumbered, not read as this one's.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { DRAFT_FLOW, EMPTY_DRAFT, canAdvance, forStorage, loadDraft, withSchool, type Draft } from './draft';
import { CHAPTERS, LAST, SCREENS, screenIndex } from './flow';
import { readOnboardingDraft, writeOnboardingDraft } from '@/lib/onboardingDraft';

const AGREED: Draft = {
  ...EMPTY_DRAFT, name: 'Ada', lastName: 'Lovelace', school: 'bu', year: 'junior', coursesLater: true,
  screen: LAST, done: [0, 1, 2, 3, 4, 5],
  termsEnd: true, termsOk: true, privEnd: true, privOk: true,
};

/** A draft of this flow, stamped as the flow stores one. */
function resumed(saved: object): Draft | null {
  writeOnboardingDraft('user_a', { ...saved, flow: DRAFT_FLOW });
  return loadDraft('user_a');
}
/** A draft as the nine-screen flow stored it: no stamp, no majors or minors. */
function resumedOld(saved: Partial<Draft>): Draft | null {
  const old: Record<string, unknown> = { ...EMPTY_DRAFT, ...saved };
  delete old.majors;
  delete old.minors;
  writeOnboardingDraft('user_a', old);
  return loadDraft('user_a');
}

describe('the Terms and Privacy answers', () => {
  afterEach(() => localStorage.clear());

  it('are left out of what is stored', () => {
    writeOnboardingDraft('user_a', forStorage(AGREED));
    expect(readOnboardingDraft('user_a')).toMatchObject({
      termsEnd: false, termsOk: false, privEnd: false, privOk: false, name: 'Ada', lastName: 'Lovelace',
    });
  });

  it('are agreed to again: a draft saved past them resumes at the Terms', () => {
    expect(resumed(AGREED)).toEqual({
      ...AGREED, screen: screenIndex('terms'), termsEnd: false, termsOk: false, privEnd: false, privOk: false,
    });
  });

  it('are dropped, with their versions, from a draft saved before they stopped being stored', () => {
    const d = resumed({ ...AGREED, termsVersion: '2026-10-22', privacyVersion: '2026-11-03' });
    expect(d).toMatchObject({ screen: screenIndex('terms'), termsOk: false, privOk: false });
    expect(d).not.toHaveProperty('termsVersion');
    expect(d).not.toHaveProperty('privacyVersion');
  });

  it('leave a draft short of the legal screens where it was', () => {
    expect(resumed({ ...EMPTY_DRAFT, screen: 4 })?.screen).toBe(4);
  });
});

describe('the flow a stored draft counts in', () => {
  afterEach(() => localStorage.clear());

  it('is stamped on what is stored, and is not part of the draft read back', () => {
    writeOnboardingDraft('user_a', forStorage({ ...EMPTY_DRAFT, name: 'Ada', majors: ['Biology'], screen: 4, done: [0, 1, 2] }));
    expect(readOnboardingDraft('user_a')).toMatchObject({ flow: DRAFT_FLOW, majors: ['Biology'], screen: 4 });
    const d = loadDraft('user_a');
    expect(d).toEqual({ ...EMPTY_DRAFT, name: 'Ada', majors: ['Biology'], screen: 4, done: [0, 1, 2] });
    expect(d).not.toHaveProperty('flow');
  });

  it('is ten screens over seven chapters, the studies between the school and the courses', () => {
    expect(SCREENS.map(s => s.id)).toEqual([
      'name', 'birthday', 'school', 'studies', 'courses', 'tour', 'features', 'terms', 'privacy', 'connect',
    ]);
    expect(SCREENS.map(s => CHAPTERS[s.ch])).toEqual([
      'About you', 'About you', 'Your school', 'Your studies', 'Your courses', 'Get to know Sapling',
      'Get to know Sapling', 'Terms', 'Terms', 'Connect your accounts',
    ]);
  });

  // The nine screens were name, birthday, school, courses, tour, features,
  // terms, privacy, connect; the six chapters About you, Your school, Your
  // courses, Get to know Sapling, Terms, Connect your accounts.
  it.each([
    ['the name', 0, [], 'name', []],
    ['the birthday', 1, [], 'birthday', []],
    ['the school', 2, [0], 'school', [0]],
    ['the school, gone back to from the courses', 2, [0, 1], 'school', [0, 1]],
  ] as const)('a nine-screen draft on %s resumes there', (_, screen, done, id, doneNow) => {
    const d = resumedOld({ name: 'Ada', school: 'bu', screen, done: [...done] });
    expect(d).toMatchObject({ name: 'Ada', school: 'bu', screen: screenIndex(id), done: doneNow, majors: [], minors: [] });
  });

  it.each([
    ['the courses', 3, [0, 1]],
    ['the tour', 4, [0, 1, 2]],
    ['the Privacy Policy', 7, [0, 1, 2, 3]],
    ['Connect', 8, [0, 1, 2, 3, 4]],
  ] as const)('a nine-screen draft on %s resumes on the studies screen, its answers kept', (_, screen, done) => {
    const courses = [{ id: 'c1', course_code: 'CAS CS 111', course_name: 'Intro' }];
    const d = resumedOld({ name: 'Ada', school: 'bu', year: 'junior', courses, conn: { gcal: true }, screen, done: [...done] });
    expect(d).toEqual({
      ...EMPTY_DRAFT, name: 'Ada', school: 'bu', year: 'junior', courses, conn: { gcal: true },
      // Not the courses' old number read as this flow's (3 is the studies
      // screen by chance; 4 would be the courses, 8 the Privacy Policy).
      screen: screenIndex('studies'),
      // Only the chapters that mean what they did: old 2..5 were the courses
      // on, and would mark the studies chapter and its neighbours finished.
      done: [0, 1],
    });
    // The year the courses screen asked for is already there: Next is open.
    expect(canAdvance('studies', d!, 20, false)).toBe(true);
  });

  it('reads a flow-2 draft (the same screens, no school name) as it is', () => {
    writeOnboardingDraft('user_a', { ...EMPTY_DRAFT, name: 'Ada', school: 'bu', screen: 4, done: [0, 1, 2], flow: 2, schoolName: undefined });
    expect(DRAFT_FLOW).toBe(3);
    expect(loadDraft('user_a')).toEqual({ ...EMPTY_DRAFT, name: 'Ada', school: 'bu', screen: 4, done: [0, 1, 2] });
  });

  it('refuses a draft with a school it does not know', () => {
    expect(resumed({ ...EMPTY_DRAFT, school: 'mit' })).toBeNull();
    expect(resumed({ ...EMPTY_DRAFT, school: 'other', schoolName: 3 })).toBeNull();
  });

  it('refuses a draft whose majors or minors are not lists of names', () => {
    expect(resumed({ ...EMPTY_DRAFT, majors: 'Biology' })).toBeNull();
    expect(resumed({ ...EMPTY_DRAFT, minors: [3] })).toBeNull();
  });
});

describe('what each screen needs before Next', () => {
  const d: Draft = { ...EMPTY_DRAFT, name: 'Ada', school: 'bu' };

  it('the school screen needs Boston University, or another school with a name', () => {
    expect(canAdvance('school', { ...d, school: '' }, 20, false)).toBe(false);
    expect(canAdvance('school', d, 20, false)).toBe(true);
    expect(canAdvance('school', { ...d, school: 'other', schoolName: '  ' }, 20, false)).toBe(false);
    expect(canAdvance('school', { ...d, school: 'other', schoolName: 'Tufts' }, 20, false)).toBe(true);
  });

  it('another school drops the catalog courses picked and keeps the typed ones', () => {
    const catalog = { id: 'c1', course_code: 'CAS CS 111', course_name: 'Intro' };
    const own = { id: 'custom:x', course_code: '', course_name: 'Seminar', custom: true as const };
    expect(withSchool({ ...d, courses: [catalog, own] }, 'other')).toEqual({ school: 'other', courses: [own] });
    expect(withSchool({ ...d, courses: [catalog, own] }, 'bu')).toEqual({ school: 'bu' });
  });

  it('the studies screen needs a year, and nothing else', () => {
    expect(canAdvance('studies', d, 20, false)).toBe(false);
    expect(canAdvance('studies', { ...d, majors: ['Biology'], minors: ['Dance'] }, 20, false)).toBe(false);
    expect(canAdvance('studies', { ...d, year: 'freshman' }, 20, false)).toBe(true);
  });

  it('the courses screen needs a course or "add them later", and no longer the year', () => {
    const course = { id: 'c1', course_code: 'CAS CS 111', course_name: 'Intro' };
    expect(canAdvance('courses', d, 20, false)).toBe(false);
    expect(canAdvance('courses', { ...d, courses: [course] }, 20, false)).toBe(true);
    expect(canAdvance('courses', { ...d, coursesLater: true }, 20, false)).toBe(true);
    expect(canAdvance('courses', { ...d, year: 'junior' }, 20, false)).toBe(false);
  });
});
