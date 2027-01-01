import type { AudienceLead } from '@swift-wing/database';
import type { AudienceMatch } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { createMatchCounter } from './count-matches.ts';

const nothing = {
  name: null,
  company: null,
  company_domain: null,
  job_title: null,
  industry: null,
  company_size: null,
  work_email: null,
  phone: null,
  linkedin_url: null,
  country: null,
  agreed_to_ads_on: null,
  ads_agreement: null,
};
const everyWay = { name: true, email: true, phone: true };

function lead(
  values: Partial<AudienceLead['lead']>,
  { isOwn = true, isOptedOut = false } = {},
): AudienceLead {
  return {
    rowId: 'row',
    lead: { ...nothing, ...values },
    isOptedOut,
    isEmailOwn: isOwn,
    isPhoneOwn: isOwn,
  };
}

function count(leads: readonly AudienceLead[], match: AudienceMatch = everyWay) {
  const counter = createMatchCounter({ platforms: ['linkedin', 'meta', 'google_ads'], match });
  leads.forEach(counter.add);
  return counter.read();
}

function reasons(leads: readonly AudienceLead[], match?: AudienceMatch) {
  return count(leads, match).platforms.map(({ nobodyBecause }) => nobodyBecause);
}

const ada = { name: 'Ada Lovelace', company: 'Engines', work_email: 'ada@engines.example' };

test('counts leads by detail and people by platform, each person once', () => {
  const counts = count([
    lead(ada),
    lead({ ...ada, work_email: 'ADA@engines.example ' }),
    lead({ name: 'Grace Hopper', company: 'Compilers' }),
    lead({ name: 'Cher', company: 'Songs', phone: '030 123456', country: 'Germany' }),
    lead({ phone: '123' }),
    lead({ ...ada, work_email: 'gone@engines.example' }, { isOptedOut: true }),
  ]);

  expect(counts).toEqual({
    leadCount: 5,
    withNameAndCompany: 3,
    withEmail: 2,
    withPhone: 1,
    platforms: [
      { platform: 'linkedin', usable: 2, nobodyBecause: null },
      { platform: 'meta', usable: 2, nobodyBecause: null },
      { platform: 'google_ads', usable: 2, nobodyBecause: null },
    ],
  });
});

test('counts only the ticked ways of matching', () => {
  const people = [lead(ada), lead({ name: 'Grace Hopper', company: 'Compilers' })];
  const emailOnly = count(people, { name: false, email: true, phone: false });

  expect(emailOnly.platforms.map(({ usable }) => usable)).toEqual([1, 1, 1]);
});

test('leaves out for Google Ads what Swiftwing found, and says so', () => {
  const counts = count([lead(ada, { isOwn: false })]);

  expect(counts.platforms).toEqual([
    { platform: 'linkedin', usable: 1, nobodyBecause: null },
    { platform: 'meta', usable: 1, nobodyBecause: null },
    { platform: 'google_ads', usable: 0, nobodyBecause: 'found_details' },
  ]);
});

test('says which details are missing when nobody can be matched', () => {
  const nameless = [lead({ company: 'Engines' })];

  expect(reasons(nameless)).toEqual(['no_emails', 'no_emails_or_phones', 'no_emails_or_phones']);
  expect(reasons(nameless, { name: true, email: false, phone: true })).toEqual([
    'no_names',
    'no_phones',
    'no_phones',
  ]);
  expect(reasons([], { name: false, email: true, phone: false })).toEqual([
    'no_emails',
    'no_emails',
    'no_emails',
  ]);
});
