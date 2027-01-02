import { adCountryRules } from '@swift-wing/shared';
import type { AdCountryRule } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { describeRule } from './describe-rules.ts';

const rule: AdCountryRule = {
  ...{ name: 'Testland', countries: ['TL'], level: 'opt_out', isOff: false, platforms: null },
  ...{ why: 'Because.', certainty: 'Not settled', sources: [], checkedOn: '2026-12-30' },
};
const agreement =
  'Only people with a date when they agreed to ads, and only with details they gave themselves';

test('says in words who can be sent', () => {
  const who = (change: Partial<AdCountryRule>) => describeRule({ ...rule, ...change }).who;
  expect(who({})).toBe('Everybody who did not say no, but only with details you have yourself');
  expect(who({ level: 'agreement' })).toBe(agreement);
  expect(who({ level: 'agreement', platforms: ['meta'] })).toBe(`${agreement}, at Meta only`);
  expect(who({ level: 'agreement', platforms: ['meta'], isOff: true })).toBe(
    'Nobody, it is off for now',
  );
  expect(who({ level: 'closed' })).toBe('Nobody');
});

test('says how sure we are, and the day it was checked', () => {
  expect(describeRule(rule)).toMatchObject({
    certainty: 'Not settled',
    checkedOn: '30 December 2026',
  });
  expect(describeRule({ ...rule, checkedOn: null }).checkedOn).toBe('Not checked yet');
});

test('no rule promises that something is legal or allowed', () => {
  for (const one of adCountryRules) {
    expect(describeRule(one).who).not.toMatch(/legal|allowed/i);
  }
});
