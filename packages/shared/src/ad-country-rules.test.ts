import { expect, test } from 'vitest';
import { adCountryRules, findAdCountryRule, otherCountriesRule } from './ad-country-rules.ts';
import { countries } from './countries.ts';

const europeanUnion =
  'AT BE BG CY CZ DE DK EE ES FI FR GR HR HU IE IT LT LU LV MT NL PL PT RO SE SI SK'.split(' ');

test('has one rule for each country', () => {
  const listed = adCountryRules.flatMap((rule) => rule.countries);
  const known = new Set(['EU', ...countries.map(({ code }) => code)]);
  expect(new Set(listed).size).toBe(listed.length);
  expect(listed.filter((code) => !known.has(code))).toEqual([]);
});

test.each([
  [['US'], 'opt_out', 'Our reading'],
  [['SA'], 'agreement', 'Not settled'],
  [['EU', ...europeanUnion, 'IS', 'LI', 'NO'], 'agreement', 'Our careful choice'],
  [['QA', 'OM', 'MA'], 'agreement', 'Our careful choice'],
  [['GB', 'AE', 'JO'], 'agreement', 'Our careful choice'],
  [['BH', 'KW'], 'agreement', 'Not settled'],
  [['EG'], 'closed', 'Our careful choice'],
])('holds the rule of %j', (codes, level, certainty) => {
  const rules = new Set(codes.map((code) => findAdCountryRule(code)));
  expect(rules.size).toBe(1);
  expect([...rules]).toMatchObject([{ level, certainty }]);
  expect([...rules][0]?.countries).toHaveLength(codes.length);
});

test('keeps Saudi Arabia off, and open for Meta only once it is on', () => {
  expect(findAdCountryRule('SA')).toMatchObject({ isOff: true, platforms: ['meta'] });
  expect(adCountryRules.filter(({ isOff, platforms }) => isOff || platforms !== null)).toHaveLength(
    1,
  );
});

test.each(['CH', 'BR', 'PR', 'XK', null])('has not read the law of %j', (code) => {
  expect(findAdCountryRule(code)).toBe(otherCountriesRule);
  expect(otherCountriesRule).toMatchObject({
    level: 'agreement',
    why: 'We have not read the law.',
    certainty: 'Not checked',
    sources: [],
  });
  expect(adCountryRules).toContain(otherCountriesRule);
});

test.each(['sa', ' SA ', 'Sa\n'])('finds the rule of the code %j', (code) => {
  expect(findAdCountryRule(code)).toBe(findAdCountryRule('SA'));
  expect(findAdCountryRule(code).name).toBe('Saudi Arabia');
});

test.each(['Bahrain', 'Kuwait', 'Morocco', 'Qatar', 'Oman', 'Jordan'])(
  'names a source for %s in a shared row',
  (name) => {
    const labels = adCountryRules.flatMap(({ sources }) => sources.map(({ label }) => label));
    expect(labels.some((label) => label.startsWith(`${name}: `))).toBe(true);
  },
);

test('has a readable name, and a source and a day in each row whose law was read', () => {
  for (const { name, why, certainty, sources, checkedOn } of adCountryRules) {
    expect(name).not.toBe('');
    expect(why).toMatch(/\.$/);
    expect(sources.filter(({ url }) => new URL(url).protocol !== 'https:')).toEqual([]);
    if (certainty === 'Not checked') {
      expect({ sources, checkedOn }).toEqual({ sources: [], checkedOn: null });
    } else {
      expect(sources).not.toEqual([]);
      expect(checkedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
    expect(new Set(sources.map(({ label }) => label)).size).toBe(sources.length);
  }
  expect(adCountryRules.filter(({ certainty }) => certainty === 'Not checked')).toEqual([
    otherCountriesRule,
  ]);
  const checkedLater = adCountryRules.filter(({ checkedOn }) => checkedOn === '2027-01-01');
  expect(checkedLater.map(({ name }) => name)).toEqual([
    'United States',
    'Saudi Arabia',
    'Qatar, Oman and Morocco',
    'Bahrain and Kuwait',
  ]);
});
