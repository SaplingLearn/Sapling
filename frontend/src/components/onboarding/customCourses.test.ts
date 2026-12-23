import { describe, expect, it } from 'vitest';
import {
  MAX_COURSES, cleanDescription, cleanSchoolName, parseCredits, courseTitle, customCourse, hasCustom, isCustom, splitCourses,
} from './customCourses';

describe('typed courses', () => {
  it('need a name; the code is optional; both are cleaned and capped', () => {
    expect(customCourse('CS 1', '   ')).toBeNull();
    const c = customCourse('  CHEM   130 ', ' General  Chemistry ')!;
    expect(c).toMatchObject({ course_code: 'CHEM 130', course_name: 'General Chemistry', custom: true });
    expect(c.id.startsWith('custom:')).toBe(true);
    expect(customCourse('', 'Seminar')).toMatchObject({ course_code: '', course_name: 'Seminar' });
    expect(customCourse('x'.repeat(50), 'y'.repeat(200))).toMatchObject({ course_code: 'x'.repeat(32), course_name: 'y'.repeat(120) });
    expect(MAX_COURSES).toBe(20);
  });

  it('are the same course when code and name match, case and spacing ignored', () => {
    const a = customCourse('CHEM 130', 'General Chemistry')!;
    expect(customCourse('chem  130', 'general chemistry')!.id).toBe(a.id);
    expect(hasCustom([a], customCourse('chem 130', 'GENERAL CHEMISTRY')!)).toBe(true);
    expect(hasCustom([a], customCourse('', 'General Chemistry')!)).toBe(false);
    // A catalog course with the same code is not a typed one.
    expect(hasCustom([{ id: 'c1', course_code: 'CHEM 130', course_name: 'General Chemistry' }], a)).toBe(false);
  });

  it('never share an id with a different course, whatever the punctuation', () => {
    const ids = [
      customCourse('', 'Art: History')!.id, customCourse('', 'Art / History')!.id,
      customCourse('', 'Art-History')!.id, customCourse('Art', 'History')!.id,
      customCourse('Art/', 'History')!.id, customCourse('', 'Art/History')!.id,
    ];
    expect(new Set(ids).size).toBe(ids.length);
    expect(customCourse(' ART ', 'Art  /  History')!.id).toBe(customCourse('art', 'art / history')!.id);
  });

  it('travel apart from catalog ids in the save', () => {
    const own = customCourse('', 'Seminar')!;
    const catalog = { id: 'c1', course_code: 'CS 111', course_name: 'Intro' };
    expect(isCustom(own)).toBe(true);
    expect(isCustom(catalog)).toBe(false);
    expect(splitCourses([catalog, own])).toEqual({ courseIds: ['c1'], custom: [{ course_code: '', course_name: 'Seminar' }] });
    expect(courseTitle(own)).toBe('Seminar');
    expect(courseTitle(catalog)).toBe('CS 111');
  });

  it('a school name is cleaned, and empty is none', () => {
    expect(cleanSchoolName('  Univ   of Michigan ')).toBe('Univ of Michigan');
    expect(cleanSchoolName('   ')).toBeNull();
    expect(cleanSchoolName('s'.repeat(200))).toHaveLength(120);
  });
});

describe('credits', () => {
  it('are empty (none), or a whole number from 1 to 12', () => {
    expect(parseCredits('')).toBeNull();
    expect(parseCredits('  ')).toBeNull();
    expect(parseCredits('4')).toBe(4);
    expect(parseCredits(' 1 ')).toBe(1);
    expect(parseCredits('12')).toBe(12);
    for (const bad of ['0', '-1', '13', '2.5', '1.0', '4e0', 'four', 'NaN', 'Infinity']) expect(parseCredits(bad)).toBe('invalid');
  });
});

describe('descriptions', () => {
  it('are trimmed, capped at 1000, and empty is none', () => {
    expect(cleanDescription('  ')).toBeNull();
    expect(cleanDescription(' Labs on Fridays ')).toBe('Labs on Fridays');
    expect(cleanDescription('x'.repeat(1200))).toHaveLength(1000);
  });
});
