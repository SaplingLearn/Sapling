/**
 * The studies screen's lists and rules: what is offered, how a typed name is
 * matched, and what can be added.
 */
import { describe, expect, it } from 'vitest';
import {
  BU_MAJORS, BU_MINORS, MAX_PROGRAMS, PROGRAM_MAX_LENGTH,
  chosenPrograms, cleanProgram, isPicked, listedAs, matchPrograms, programMatches, programSlug, sameProgram, withSlot,
} from './studies';

describe('the lists of majors and minors', () => {
  it.each([['majors', BU_MAJORS], ['minors', BU_MINORS]] as const)('%s are tidy: sorted, no repeats, no stray spaces', (_, list) => {
    expect(list.length).toBeGreaterThan(50);
    expect(new Set(list.map(p => p.toLowerCase())).size).toBe(list.length);
    expect([...list].sort((a, b) => a.localeCompare(b, 'en'))).toEqual([...list]);
    for (const p of list) {
      expect(cleanProgram(p)).toBe(p);
      expect(p.length).toBeLessThanOrEqual(PROGRAM_MAX_LENGTH);
    }
  });

  it('give every program its own test id slug', () => {
    for (const list of [BU_MAJORS, BU_MINORS]) {
      expect(new Set(list.map(programSlug)).size).toBe(list.length);
    }
    expect(programSlug('Computer Science')).toBe('computer-science');
    expect(programSlug('Film & Television')).toBe('film-television');
    expect(programSlug("Women's, Gender & Sexuality Studies")).toBe('womens-gender-sexuality-studies');
    expect(programSlug('  Marine   Biology ')).toBe('marine-biology');
  });
});

describe('cleanProgram', () => {
  it('collapses spaces and caps the name, well inside the save\'s 200 characters', () => {
    expect(cleanProgram('  Marine   Biology ')).toBe('Marine Biology');
    expect(cleanProgram('   ')).toBe('');
    expect(cleanProgram('x'.repeat(300))).toHaveLength(PROGRAM_MAX_LENGTH);
    expect(PROGRAM_MAX_LENGTH).toBeLessThanOrEqual(200);
  });
});

describe('matchPrograms', () => {
  it('puts names that start with the text first, then a word that does, then the rest', () => {
    expect(matchPrograms(BU_MAJORS, 'comp', [])).toEqual([
      'Comparative Literature', 'Computer Engineering', 'Computer Science', 'Computer Science & Economics',
      'Linguistics & Computer Science', 'Mathematics & Computer Science', 'Music Composition & Theory',
      'Physics & Computer Science',
    ]);
    expect(matchPrograms(['Mathematics', 'Applied Mathematics', 'Aftermath Studies'], 'math', [])).toEqual([
      'Mathematics', 'Applied Mathematics', 'Aftermath Studies',
    ]);
  });

  it('ignores capitals and spaces around the text, and leaves out the other field\'s program', () => {
    expect(matchPrograms(BU_MINORS, '  STATIS ', [])).toEqual(['Statistics']);
    expect(matchPrograms(BU_MINORS, 'statis', ['statistics'])).toEqual([]);
    expect(matchPrograms(BU_MINORS, 'zzz', [])).toEqual([]);
  });

  it('with nothing typed offers the whole list, less what is picked', () => {
    expect(matchPrograms(BU_MINORS, '', [])).toEqual([...BU_MINORS]);
    expect(matchPrograms(BU_MINORS, '', ['Dance'])).toHaveLength(BU_MINORS.length - 1);
    // An empty other field takes nothing out.
    expect(matchPrograms(BU_MINORS, '', [''])).toHaveLength(BU_MINORS.length);
  });
});

describe('a chosen program', () => {
  it('is matched to a listed one whatever its capitals, and to another whatever its spacing', () => {
    expect(listedAs(BU_MAJORS, 'ECONOMICS')).toBe('Economics');
    expect(listedAs(BU_MAJORS, ' computer   science ')).toBe('Computer Science');
    expect(listedAs(BU_MAJORS, 'Econ')).toBeUndefined();
    expect(listedAs(BU_MAJORS, '')).toBeUndefined();
    expect(sameProgram('Marine Biology', ' marine  BIOLOGY')).toBe(true);
    expect(sameProgram('', '')).toBe(false);
    expect(isPicked(['Marine Biology'], 'MARINE  BIOLOGY')).toBe(true);
    expect(isPicked([''], '')).toBe(false);
    expect(programMatches('Marine Biology', 'bio')).toBe(true);
    expect(programMatches('Marine Biology', '')).toBe(true);
    expect(programMatches('Marine Biology', 'chem')).toBe(false);
  });
});

describe('the fields the draft keeps', () => {
  it('are a list with an entry a field, empty ones included', () => {
    expect(withSlot([], 0, 'Biology')).toEqual(['Biology']);
    expect(withSlot(['Biology'], 0, '')).toEqual(['']);
    // Asking for a second field adds an empty one, even beside an empty first.
    expect(withSlot(['Biology'], 1, '')).toEqual(['Biology', '']);
    expect(withSlot([], 1, '')).toEqual(['', '']);
    expect(withSlot(['Biology', ''], 1, 'Chemistry')).toEqual(['Biology', 'Chemistry']);
    expect(withSlot(['Biology', 'Chemistry'], 0, '')).toEqual(['', 'Chemistry']);
  });

  it('are sent without the empty ones or a repeat, tidied, two at most', () => {
    expect(MAX_PROGRAMS).toBe(2);
    expect(chosenPrograms([])).toEqual([]);
    expect(chosenPrograms(['', ''])).toEqual([]);
    expect(chosenPrograms(['', 'Chemistry'])).toEqual(['Chemistry']);
    expect(chosenPrograms(['  Marine   Biology ', 'marine biology'])).toEqual(['Marine Biology']);
    expect(chosenPrograms(['A', 'B', 'C'])).toEqual(['A', 'B']);
    expect(chosenPrograms(['x'.repeat(300)])[0]).toHaveLength(PROGRAM_MAX_LENGTH);
  });
});
