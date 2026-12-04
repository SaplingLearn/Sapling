// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import {
  AGE_GATE_MS, YEAR_SPAN, ageGateKey, ageOn, daysInMonth, isMinor, isUnder13,
  rememberUnder13, under13Remembered,
} from './age';
import { USER_SCOPED_LOCAL_KEYS, USER_SCOPED_LOCAL_PREFIXES, clearUserScopedStorage } from '@/lib/userScopedStorage';

describe('ageOn', () => {
  it('counts a birthday later this year as not yet reached', () => {
    const today = new Date(2026, 10, 7);
    expect(ageOn(today, '11', '8', '2013')).toBe(12);
    expect(ageOn(today, '11', '7', '2013')).toBe(13);
    expect(ageOn(today, '', '7', '2013')).toBeNull();
  });

  it('sorts ages into under 13, 13-17 and adults', () => {
    expect([isUnder13(12), isUnder13(13), isUnder13(null)]).toEqual([true, false, false]);
    expect([isMinor(12), isMinor(13), isMinor(17), isMinor(18), isMinor(null)]).toEqual([false, true, true, false, false]);
  });
});

describe('the days a month has and the years a birthday can be in', () => {
  it('has only the days the month and year have', () => {
    expect(daysInMonth('', '')).toBe(31);
    expect(daysInMonth('2', '')).toBe(29);
    expect(daysInMonth('2', '2001')).toBe(28);
    expect(daysInMonth('2', '2000')).toBe(29);
    expect(daysInMonth('4', '2001')).toBe(30);
  });

  it('goes back 100 years', () => {
    expect(YEAR_SPAN).toBe(100);
  });
});

describe('the under-13 memory', () => {
  afterEach(() => localStorage.clear());
  const NOW = 1_800_000_000_000;

  it('holds for a day for that account, then lapses', () => {
    expect(under13Remembered('u1', NOW)).toBe(false);
    rememberUnder13('u1', NOW);
    expect(under13Remembered('u1', NOW + AGE_GATE_MS - 1)).toBe(true);
    expect(under13Remembered('u1', NOW + AGE_GATE_MS)).toBe(false);
    expect(under13Remembered('u1', NOW)).toBe(false);
  });

  it('blocks only the account that gave it', () => {
    rememberUnder13('u1', NOW);
    expect(under13Remembered('u2', NOW + 1)).toBe(false);
    expect(under13Remembered('', NOW + 1)).toBe(false);
  });

  it('survives a sign-out', () => {
    rememberUnder13('u1', NOW);
    clearUserScopedStorage();
    expect(under13Remembered('u1', NOW + 1)).toBe(true);
    const key = ageGateKey('u1');
    expect(USER_SCOPED_LOCAL_KEYS as readonly string[]).not.toContain(key);
    expect(USER_SCOPED_LOCAL_PREFIXES.some((p) => key.startsWith(p))).toBe(false);
  });

  it('ignores a stored time further out than a day', () => {
    localStorage.setItem(ageGateKey('u1'), String(NOW + 10 * AGE_GATE_MS));
    expect(under13Remembered('u1', NOW)).toBe(false);
  });
});
