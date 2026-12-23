// @vitest-environment jsdom
/**
 * Finishing onboarding: the name the save sends, the save's timeout, what each
 * failure means, and where a successful save goes next.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const submitOnboardingProfile = vi.fn();
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  submitOnboardingProfile: (...a: unknown[]) => submitOnboardingProfile(...a),
}));

import { ApiError } from '@/lib/api';
import { EMPTY_DRAFT } from './draft';
import crisisFixture from '@/test-utils/crisisSupport.json';
import {
  CrisisSaveError, SAVE_TIMEOUT_MS, SaveTimeoutError, classifySaveError, cleanName, handoffFor, saveProfile,
} from './profile';

describe('cleanName', () => {
  it('collapses spaces and caps the field at 80 characters', () => {
    expect(cleanName('  Countess  Ada ')).toBe('Countess Ada');
    expect(cleanName('')).toBe('');
    expect(cleanName('y'.repeat(100))).toHaveLength(80);
  });
});

describe('saveProfile', () => {
  afterEach(() => {
    vi.useRealTimers();
    submitOnboardingProfile.mockReset();
  });

  const draft = { ...EMPTY_DRAFT, name: 'Ada', year: 'junior', courses: [{ id: 'c1', course_code: 'CS 111', course_name: 'CS' }] };

  it('sends the two name fields as the student left them', async () => {
    submitOnboardingProfile.mockResolvedValue({ ok: true });
    await saveProfile({ userId: 'u1', draft: { ...draft, name: ' Ada ', lastName: 'King  Lovelace' }, under18: false });
    expect(submitOnboardingProfile.mock.calls[0][0]).toMatchObject({ first_name: 'Ada', last_name: 'King Lovelace' });
  });

  it('sends the year, majors and minors from the studies screen, as lists (empty ones included)', async () => {
    submitOnboardingProfile.mockResolvedValue({ ok: true });
    await saveProfile({ userId: 'u1', draft, under18: false });
    expect(submitOnboardingProfile.mock.calls[0][0]).toMatchObject({ year: 'junior', majors: [], minors: [] });
    const studies = { ...draft, year: 'senior', majors: ['Computer Science', 'Marine Biology'], minors: ['Statistics'] };
    await saveProfile({ userId: 'u1', draft: studies, under18: false });
    expect(submitOnboardingProfile.mock.calls[1][0]).toMatchObject({
      year: 'senior', majors: ['Computer Science', 'Marine Biology'], minors: ['Statistics'],
    });
    // The draft has an entry a field: one left empty, or holding a repeat, is not sent.
    const gaps = { ...draft, majors: ['', ' Marine   Biology '], minors: ['Statistics', 'statistics'] };
    await saveProfile({ userId: 'u1', draft: gaps, under18: false });
    expect(submitOnboardingProfile.mock.calls[2][0]).toMatchObject({ majors: ['Marine Biology'], minors: ['Statistics'] });
    await saveProfile({ userId: 'u1', draft: { ...draft, majors: [''], minors: ['', ''] }, under18: false });
    expect(submitOnboardingProfile.mock.calls[3][0]).toMatchObject({ majors: [], minors: [] });
  });

  it('sends the courses, or none when the student will add them later', async () => {
    submitOnboardingProfile.mockResolvedValue({ ok: true });
    await saveProfile({ userId: 'u1', draft, under18: false });
    expect(submitOnboardingProfile.mock.calls[0][0]).toMatchObject({ course_ids: ['c1'], under_18: false });
    await saveProfile({ userId: 'u1', draft: { ...draft, coursesLater: true }, under18: true });
    expect(submitOnboardingProfile.mock.calls[1][0]).toMatchObject({ course_ids: [], under_18: true });
  });

  it('sends typed courses apart from catalog ids, and the school name only for another school', async () => {
    submitOnboardingProfile.mockResolvedValue({ ok: true });
    const own = { id: 'custom:x', course_code: '', course_name: 'Writing Seminar', custom: true as const };
    await saveProfile({ userId: 'u1', draft: { ...draft, school: 'bu', schoolName: 'Ignored', courses: [...draft.courses, own] }, under18: false });
    expect(submitOnboardingProfile.mock.calls[0][0]).toMatchObject({
      course_ids: ['c1'], custom_courses: [{ course_code: '', course_name: 'Writing Seminar' }], school_name: null,
    });
    await saveProfile({ userId: 'u1', draft: { ...draft, school: 'other', schoolName: '  Univ  of Michigan ', courses: [own] }, under18: false });
    expect(submitOnboardingProfile.mock.calls[1][0]).toMatchObject({
      course_ids: [], custom_courses: [{ course_code: '', course_name: 'Writing Seminar' }], school_name: 'Univ of Michigan',
    });
    await saveProfile({ userId: 'u1', draft: { ...draft, school: 'other', schoolName: 'Tufts', courses: [own], coursesLater: true }, under18: false });
    expect(submitOnboardingProfile.mock.calls[2][0]).toMatchObject({ course_ids: [], custom_courses: [], school_name: 'Tufts' });
  });

  it('rejects with the answer when the crisis screen fired (ok: false), which classifies as "crisis"', async () => {
    const answer = { ok: false, user_id: 'u1', courses_linked: 0, reply: 'text', crisis_support: crisisFixture };
    submitOnboardingProfile.mockResolvedValue(answer);
    const err = await saveProfile({ userId: 'u1', draft, under18: false }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CrisisSaveError);
    expect(classifySaveError(err)).toEqual({ kind: 'crisis', response: answer });
    // A plain success is not one.
    submitOnboardingProfile.mockResolvedValue({ ok: true, user_id: 'u1', courses_linked: 1 });
    await expect(saveProfile({ userId: 'u1', draft, under18: false })).resolves.toBeUndefined();
  });

  it(`gives up after ${SAVE_TIMEOUT_MS / 1000} s, and aborts the request`, async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    submitOnboardingProfile.mockImplementation((_p: unknown, init: { signal: AbortSignal }) => {
      signal = init.signal;
      return new Promise(() => {});
    });
    const saving = saveProfile({ userId: 'u1', draft, under18: false });
    const outcome = saving.catch((e: unknown) => e);
    vi.advanceTimersByTime(SAVE_TIMEOUT_MS - 1);
    expect(signal?.aborted).toBe(false);
    vi.advanceTimersByTime(1);
    const err = await outcome;
    expect(err).toBeInstanceOf(SaveTimeoutError);
    expect(signal?.aborted).toBe(true);
    expect(classifySaveError(err)).toEqual({
      kind: 'error', message: 'Saving took too long. Check your connection and try again.',
    });
  });
});

describe('classifySaveError', () => {
  const coded = (status: number, code: string) =>
    new ApiError(JSON.stringify({ detail: { code, message: 'm' } }), status, { body: { detail: { code, message: 'm' } } });

  it('names the failures the flow handles', () => {
    expect(classifySaveError(new ApiError('{"detail":"Onboarding is already complete."}', 409))).toEqual({ kind: 'already' });
    expect(classifySaveError(coded(403, 'not_approved'))).toEqual({ kind: 'not_approved' });
    expect(classifySaveError(coded(422, 'no_known_courses'))).toEqual({ kind: 'courses' });
    expect(classifySaveError(coded(422, 'legal_outdated'))).toEqual({ kind: 'legal' });
  });

  it('turns anything else into words, never raw JSON', () => {
    const validation = new ApiError('{"detail":[{"msg":"String should have at most 80 characters"}]}', 422, {
      body: { detail: [{ msg: 'String should have at most 80 characters' }] },
    });
    expect(classifySaveError(validation)).toEqual({ kind: 'error', message: 'String should have at most 80 characters' });
    expect(classifySaveError(new ApiError('{"x":{}}', 503, { body: { x: {} } }))).toEqual({
      kind: 'error', message: "That's temporarily unavailable. Try again in a moment.",
    });
    expect(classifySaveError(new TypeError('Failed to fetch'))).toEqual({
      kind: 'error', message: "We couldn't save your profile. Please try again.",
    });
    // A 403 for another reason is not "not approved".
    expect(classifySaveError(coded(403, 'something_else')).kind).toBe('error');
  });
});

describe('handoffFor', () => {
  it('goes to the dashboard, Connected accounts, or Google Calendar consent (a full page load)', () => {
    expect(handoffFor('u1', {})).toEqual({ route: '/dashboard' });
    expect(handoffFor('u1', { gradescope: true })).toEqual({ route: '/settings/connections' });
    expect(handoffFor('u1', { gcal: true })).toEqual({ page: '/api/calendar/auth-url?user_id=u1' });
    expect(handoffFor('u 1', { gcal: true, gradescope: true })).toEqual({
      page: '/api/calendar/auth-url?user_id=u%201&next=%2Fsettings%2Fconnections',
    });
    expect(handoffFor('u1', { gcal: false, gradescope: false })).toEqual({ route: '/dashboard' });
  });
});
