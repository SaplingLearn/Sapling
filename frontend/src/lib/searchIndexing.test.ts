/**
 * Which hosts search engines may index (lib/searchIndexing.ts).
 *
 * The rule is checked the way Next applies it: a `host` condition is the regex
 * `^value$` against the request's host name, and a `missing` list means none
 * of its items may match. So each case below asks the rule itself, not a
 * second description of it.
 */
import { describe, it, expect } from 'vitest';
import nextConfig from '../../next.config';
import {
  INDEXABLE_HOSTS,
  NOINDEX_HEADER,
  isIndexableHost,
  nonPublicHostNoindexRule,
} from './searchIndexing';

/** Next's own matching for a `missing` list of host conditions. */
function ruleAppliesTo(host: string): boolean {
  const { missing } = nonPublicHostNoindexRule();
  return missing.every(item => !new RegExp(`^${item.value}$`).test(host));
}

describe('noindex on every host but the public site', () => {
  it('covers every path with X-Robots-Tag: noindex, nofollow', () => {
    const rule = nonPublicHostNoindexRule();
    expect(rule.source).toBe('/:path*');
    expect(rule.headers).toEqual([NOINDEX_HEADER]);
    expect(NOINDEX_HEADER).toEqual({ key: 'X-Robots-Tag', value: 'noindex, nofollow' });
    expect(rule.missing.every(item => item.type === 'host')).toBe(true);
  });

  it('leaves the public site indexable', () => {
    expect(INDEXABLE_HOSTS).toEqual(['saplinglearn.com', 'www.saplinglearn.com']);
    for (const host of INDEXABLE_HOSTS) expect(ruleAppliesTo(host)).toBe(false);
  });

  it.each([
    'frontend.saplinglearn.workers.dev',
    '269fc353-frontend.saplinglearn.workers.dev',
    'frontend-staging.saplinglearn.workers.dev',
    'staging.saplinglearn.com',
    'localhost',
    '127.0.0.1',
  ])('marks %s noindex', host => {
    expect(ruleAppliesTo(host)).toBe(true);
    expect(isIndexableHost(host)).toBe(false);
  });

  it('does not treat a look-alike host as the public site', () => {
    // An unescaped dot is "any character": `saplinglearnXcom` would then pass.
    for (const host of ['saplinglearnxcom', 'saplinglearn.com.evil.example', 'notsaplinglearn.com']) {
      expect(ruleAppliesTo(host)).toBe(true);
    }
  });

  it('isIndexableHost agrees with the rule, ignoring port and case', () => {
    expect(isIndexableHost('saplinglearn.com')).toBe(true);
    expect(isIndexableHost('SaplingLearn.com:443')).toBe(true);
    expect(isIndexableHost('www.saplinglearn.com')).toBe(true);
    expect(isIndexableHost(null)).toBe(false);
    expect(isIndexableHost('')).toBe(false);
  });

  it('is the rule next.config.ts serves', async () => {
    const rules = await nextConfig.headers!();
    expect(rules).toContainEqual(nonPublicHostNoindexRule());
  });
});
