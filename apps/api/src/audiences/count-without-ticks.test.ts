import { expect, test } from 'vitest';
import { countWithoutTicks } from './count-without-ticks.ts';
import type { PlatformFacts } from './count-without-ticks.ts';

const american = { level: 'opt_out' as const, answers: [], person: 1 };
const german = { level: 'agreement' as const, answers: ['Form'], person: 2 };
const noTicks = { answers: new Set<string>(), hasUsNotice: false, hasGoogleTick: false };

function countGaps(facts: Partial<PlatformFacts>) {
  const counted: string[] = [];
  const gaps = countWithoutTicks(
    {
      ...{ going: [american, german], given: noTicks, offered: new Set(['Form']) },
      ...{ platform: 'google_ads', ...facts },
    },
    ({ answers, hasUsNotice }) => {
      const words = `${[...answers].join()} ${hasUsNotice}`;
      counted.push(words);
      return { words };
    },
  );
  return { counted, gaps: gaps.map(({ missing, words }) => [missing.join(), words]) };
}

test('counts Google only once when no tick at all is the same as no tick for Google', () => {
  expect(countGaps({})).toEqual({
    counted: [' false', ' true', 'Form false'],
    gaps: [
      ['google_first_party', ' false'],
      ['agreement', ' true'],
      ['us_notice', 'Form false'],
      ['agreement,us_notice', ' false'],
    ],
  });
  expect(countGaps({ going: [german] }).counted).toEqual([' false']);
  expect(countGaps({ going: [american], offered: new Set() }).counted).toEqual([' false']);
});

test('counts again when an older tick still covers somebody', () => {
  const given = { ...noTicks, answers: new Set(['Old form']) };
  expect(countGaps({ given }).gaps).toEqual([
    ['google_first_party', ' false'],
    ['agreement', 'Old form true'],
    ['us_notice', 'Form false'],
    ['agreement,us_notice', 'Old form false'],
  ]);
});

test('a platform without a tick of its own is counted for each other tick', () => {
  expect(countGaps({ platform: 'meta' }).counted).toEqual([' true', 'Form false', ' false']);
  expect(countGaps({ platform: 'meta', going: [] }).counted).toEqual([]);
});
