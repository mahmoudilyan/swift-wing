import { describe, expect, test } from 'vitest';
import { adCountryRules } from './ad-country-rules.ts';
import {
  decideAdLead,
  findAdLevel,
  hasConfirmedAgreement,
  leftOutReasons,
  listPlatformWays,
} from './decide-ad-lead.ts';
import type { AdDetail, AdLead, LeadCountries } from './decide-ad-lead.ts';
import { adPlatforms } from './workflow-context.ts';

function from(lead: string | null, ...hints: string[]): LeadCountries {
  return { lead, isLeadFound: false, hints };
}

function foundIn(lead: string, ...hints: string[]): LeadCountries {
  return { lead, isLeadFound: true, hints };
}

const withSaudiOn = adCountryRules.map((rule) =>
  rule.countries.includes('SA') ? { ...rule, isOff: false } : rule,
);

describe('the level of a person', () => {
  test.each<[string, LeadCountries[], string[], string, string | null]>([
    ['a US lead of a US company', [from('US')], ['US'], 'opt_out', 'US'],
    ['a US lead with a US phone', [from('US', 'US')], ['US'], 'opt_out', 'US'],
    ['a company also in Saudi Arabia', [from('US')], ['US', 'SA'], 'closed', 'US'],
    ['a company also in Egypt', [from('DE')], ['EG', 'DE'], 'closed', 'DE'],
    ['a company also in Germany', [from('US')], ['US', 'DE'], 'agreement', 'US'],
    ['a company that did not say where it works', [from('US')], [], 'agreement', 'US'],
    ['a German lead', [from('DE')], ['US'], 'agreement', 'DE'],
    ['a Swiss lead', [from('CH')], ['US'], 'agreement', 'CH'],
    ['a lead in Puerto Rico', [from('PR')], ['US'], 'agreement', 'PR'],
    ['a lead in Egypt', [from('EG')], ['US'], 'closed', 'EG'],
    ['a German phone', [from('US', 'DE')], ['US'], 'agreement', 'DE'],
    ['a Saudi phone', [from('US', 'SA')], ['US'], 'closed', 'SA'],
    ['the strictest of several hints', [from('US', 'US', 'DE', 'EG')], ['US'], 'closed', 'EG'],
    ['a .eu website', [from('US', 'EU')], ['US'], 'agreement', 'EU'],
    ['a US phone of an Egyptian lead', [from('EG', 'US')], ['US'], 'closed', 'EG'],
    ['a US phone of a German lead', [from('DE', 'US')], ['US'], 'agreement', 'DE'],
    ['a tie', [from('DE', 'FR')], ['US'], 'agreement', 'DE'],
    ['a closed tie', [from('EG', 'SA')], ['EG'], 'closed', 'EG'],
    ['an unknown country', [from(null)], ['US'], 'agreement', null],
    ['an unknown country with a US phone', [from(null, 'US')], ['US'], 'agreement', null],
    ['an unknown country with a German phone', [from(null, 'DE')], ['US'], 'agreement', 'DE'],
    ['an unknown country with a Saudi phone', [from(null, 'SA')], ['US'], 'closed', 'SA'],
    ['an unknown country, closed by the company', [from(null, 'DE')], ['EG'], 'closed', null],
    ['a found US country', [foundIn('US')], ['US'], 'agreement', 'US'],
    ['a found US country with a US phone', [foundIn('US', 'US')], ['US'], 'agreement', 'US'],
    ['a found Egyptian country', [foundIn('EG')], ['US'], 'closed', 'EG'],
    ['two US leads', [from('US'), from('US')], ['US'], 'opt_out', 'US'],
    ['a US and a German lead', [from('US'), from('DE')], ['US'], 'agreement', 'DE'],
    ['a US lead and an unknown one', [from('US'), from(null)], ['US'], 'agreement', null],
    ['a US lead and a found US one', [from('US'), foundIn('US')], ['US'], 'agreement', 'US'],
    ['an own country before a hint', [from('US', 'FR'), from('DE')], ['US'], 'agreement', 'DE'],
    ['nobody', [], ['US'], 'agreement', null],
    ['small letters', [from('sa', ' eg ')], ['us'], 'closed', 'SA'],
    ['small letters in a hint', [from('us', ' eg ')], ['us'], 'closed', 'EG'],
    ['small letters of the company', [from('US')], ['us', 'eg'], 'closed', 'US'],
    ['small letters for the United States', [from(' us', 'us')], ['us '], 'opt_out', 'US'],
    ['an empty text as country', [from(' ')], ['US'], 'agreement', null],
  ])('%s', (_, people, companyCountries, level, country) => {
    for (const platform of adPlatforms) {
      expect(findAdLevel({ platform, people, companyCountries })).toEqual({ level, country });
    }
  });

  test.each<[string, LeadCountries[], string[]]>([
    ['the country', [from('SA')], ['US']],
    ['a phone', [from('US', 'SA')], ['US']],
    ['the company', [from('US')], ['SA']],
  ])('opens Saudi Arabia for Meta only once it is on, by %s', (_, people, companyCountries) => {
    const levels = adPlatforms.map((platform) => [
      platform,
      findAdLevel({ platform, people, companyCountries }).level,
      findAdLevel({ platform, people, companyCountries, rules: withSaudiOn }).level,
    ]);
    expect(levels).toEqual([
      ['linkedin', 'closed', 'closed'],
      ['meta', 'closed', 'agreement'],
      ['google_ads', 'closed', 'closed'],
    ]);
  });
});

const own: AdDetail = { isPresent: true, isFound: false, isBlocked: false };
const missing: AdDetail = { isPresent: false, isFound: false, isBlocked: false };
const found: AdDetail = { ...own, isFound: true };
const blocked: AdDetail = { ...own, isBlocked: true };
const foundAndBlocked: AdDetail = { ...found, isBlocked: true };

const agreement = { on: '2026-04-03', how: 'Tick box in our plugin' };
const agreed: AdLead = { name: own, email: own, phone: own, isOptedOut: false, agreement };
const silent: AdLead = { ...agreed, agreement: null };
const everyWay = { name: true, email: true, phone: true };
const emailAndPhone = { name: false, email: true, phone: true };
const emailOnly = { name: false, email: true, phone: false };
const phoneOnly = { name: false, email: false, phone: true };
const nobodyConfirmed = { answers: new Set<string>(), hasUsNotice: false };

type Request = Parameters<typeof decideAdLead>[0];

function decide(request: Partial<Request>) {
  return decideAdLead({
    platform: 'meta',
    level: 'agreement',
    match: everyWay,
    lead: agreed,
    confirmed: 'assumed',
    ...request,
  });
}

describe('what may be sent of a lead', () => {
  test.each([
    ['opt_out', 'meta', emailAndPhone],
    ['opt_out', 'google_ads', emailAndPhone],
    ['opt_out', 'linkedin', { name: true, email: true, phone: false }],
    ['agreement', 'meta', emailAndPhone],
    ['agreement', 'google_ads', emailAndPhone],
    ['agreement', 'linkedin', emailOnly],
  ] as const)('at the level %s to %s', (level, platform, ways) => {
    expect(decide({ level, platform })).toEqual({ ways });
  });

  test('only the ticked ways', () => {
    expect(decide({ match: emailOnly })).toEqual({ ways: emailOnly });
    expect(decide({ match: phoneOnly })).toEqual({ ways: phoneOnly });
  });

  test.each(['opt_out', 'agreement'] as const)('no found or blocked detail at %s', (level) => {
    for (const detail of [found, blocked, foundAndBlocked, missing]) {
      expect(decide({ level, lead: { ...agreed, email: detail } })).toEqual({ ways: phoneOnly });
      expect(decide({ level, lead: { ...agreed, phone: detail } })).toEqual({ ways: emailOnly });
    }
  });

  test('a US lead without a date', () => {
    expect(decide({ level: 'opt_out', lead: silent })).toEqual({ ways: emailAndPhone });
  });

  test('a name alone to LinkedIn, only at opt-out', () => {
    const lead = { ...agreed, email: missing };
    expect(decide({ platform: 'linkedin', level: 'opt_out', lead })).toEqual({
      ways: { name: true, email: false, phone: false },
    });
    expect(decide({ platform: 'linkedin', lead })).toEqual({ reason: 'no_details' });
  });
});

describe('a name that is not their own, to LinkedIn at opt-out', () => {
  const request = { platform: 'linkedin', level: 'opt_out' } as const;

  test.each([
    ['found', found, 'found_details'],
    ['blocked', blocked, 'no_details'],
  ] as const)('%s', (_, name, reason) => {
    expect(decide({ ...request, lead: { ...agreed, name } })).toEqual({ ways: emailOnly });
    expect(decide({ ...request, lead: { ...agreed, name, email: missing } })).toEqual({ reason });
  });
});

describe('why a lead is left out', () => {
  test('in the order of the reasons', () => {
    const steps: [string, Partial<Request>][] = [
      ['do_not_contact', { level: 'closed', lead: { ...silent, isOptedOut: true } }],
      ['closed', { level: 'closed', lead: silent }],
      ['no_agreement', { lead: { ...silent, email: found, phone: missing } }],
      ['found_details', { lead: { ...agreed, email: found, phone: missing } }],
      ['no_details', { lead: { ...agreed, email: missing, phone: missing } }],
      ['not_confirmed', { lead: agreed }],
    ];
    const reasons = steps.map(([, request]) => decide({ ...request, confirmed: nobodyConfirmed }));
    expect(reasons).toEqual(steps.map(([reason]) => ({ reason })));
    expect(decide({ lead: { ...agreed, email: missing, phone: missing } })).toEqual({
      reason: 'no_details',
    });
    expect(leftOutReasons).toEqual([...steps.map(([reason]) => reason), 'same_person']);
  });

  test('a lead without anything to send needs no confirmation, because it would not help', () => {
    for (const level of ['opt_out', 'agreement'] as const) {
      const request = { level, confirmed: nobodyConfirmed };
      for (const detail of [missing, blocked]) {
        expect(decide({ ...request, lead: { ...agreed, email: detail, phone: detail } })).toEqual({
          reason: 'no_details',
        });
      }
      expect(decide({ ...request, lead: { ...agreed, phone: missing } })).toEqual({
        reason: 'not_confirmed',
      });
    }
  });

  test.each([
    ['no date', null],
    ['a date without an answer', { on: '2026-04-03', how: ' ' }],
    ['an answer without a date', { on: '', how: 'Tick box' }],
  ])('%s', (_, stored) => {
    expect(decide({ lead: { ...agreed, agreement: stored } })).toEqual({ reason: 'no_agreement' });
  });

  test('a found detail counts only for a way that is used', () => {
    const lead = { ...agreed, email: missing, phone: found };
    expect(decide({ lead })).toEqual({ reason: 'found_details' });
    expect(decide({ lead, match: emailOnly })).toEqual({ reason: 'no_details' });
    expect(decide({ lead, platform: 'linkedin' })).toEqual({ reason: 'no_details' });
  });

  test('a blocked detail is no detail, also when it was found', () => {
    for (const email of [blocked, foundAndBlocked]) {
      expect(decide({ lead: { ...agreed, email, phone: missing } })).toEqual({
        reason: 'no_details',
      });
    }
  });

  test('the answer of this lead is not confirmed', () => {
    const other = { answers: new Set(['On paper']), hasUsNotice: true };
    const same = { answers: new Set([agreement.how]), hasUsNotice: false };
    expect(decide({ confirmed: other })).toEqual({ reason: 'not_confirmed' });
    expect(decide({ confirmed: same })).toEqual({ ways: emailAndPhone });
  });

  test('the notice for the United States is not confirmed', () => {
    const answers = new Set([agreement.how]);
    const level = 'opt_out';
    expect(decide({ level, confirmed: { answers, hasUsNotice: false } })).toEqual({
      reason: 'not_confirmed',
    });
    expect(decide({ level, confirmed: { answers: new Set(), hasUsNotice: true } })).toEqual({
      ways: emailAndPhone,
    });
  });
});

test('an agreement is confirmed only with its own answer, a date, and never by the US notice', () => {
  const agreement = { on: '2026-04-03', how: 'Tick box' };
  const given = { answers: new Set(['Tick box', ' ']), hasUsNotice: true };
  expect(hasConfirmedAgreement(given, { agreement })).toBe(true);
  for (const [confirmed, stored] of [
    ['assumed', agreement],
    [given, null],
    [given, { ...agreement, how: 'tick box' }],
    [given, { ...agreement, how: 'Tick box on paper' }],
    [given, { ...agreement, how: ' ' }],
    [given, { ...agreement, on: '' }],
    [{ answers: new Set<string>(), hasUsNotice: true }, agreement],
  ] as const) {
    expect(hasConfirmedAgreement(confirmed, { agreement: stored })).toBe(false);
  }
});

test('names the ways a platform can use', () => {
  const everyWay = { name: true, email: true, phone: true };
  expect(listPlatformWays('linkedin', everyWay)).toEqual(['name', 'email']);
  expect(listPlatformWays('meta', everyWay)).toEqual(['email', 'phone']);
  expect(listPlatformWays('google_ads', { ...everyWay, email: false })).toEqual(['phone']);
  expect(listPlatformWays('linkedin', { name: false, email: false, phone: true })).toEqual([]);
});
