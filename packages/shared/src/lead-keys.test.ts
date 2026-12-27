import { expect, test } from 'vitest';
import { areSamePerson, leadKeys } from './lead-keys.ts';
import type { LeadValues } from './lead-keys.ts';

const ada = { name: 'Ada Lovelace', company: 'Acme Inc.' };

function isSame(left: LeadValues, right: LeadValues) {
  const keys = [leadKeys(left), leadKeys(right)] as const;
  const answers = [areSamePerson(keys[0], keys[1]), areSamePerson(keys[1], keys[0])];
  expect(new Set(answers).size).toBe(1);
  return answers[0];
}

test('returns keys, strongest first', () => {
  expect(
    leadKeys({
      ...ada,
      company_domain: 'https://www.acme.com',
      linkedin_url: 'linkedin.com/in/Ada',
      work_email: 'ADA@acme.com',
    }),
  ).toEqual([
    { kind: 'linkedin', key: 'ada' },
    { kind: 'email', key: 'ada@acme.com' },
    { kind: 'name_domain', key: 'ada lovelace|acme.com' },
    { kind: 'name_company', key: 'ada lovelace|acme' },
  ]);
});

test('makes no key from blank or broken values', () => {
  expect(leadKeys({ name: 'n/a', company: 'Acme', company_domain: 'acme.com' })).toEqual([]);
  expect(leadKeys({ name: 'Ada', company: '-', work_email: 'ada@', linkedin_url: null })).toEqual(
    [],
  );
});

test('knows a person by a shared strong key', () => {
  expect(isSame({ work_email: 'ada@acme.com' }, { work_email: 'Ada@Acme.com' })).toBe(true);
  expect(
    isSame(
      { linkedin_url: 'linkedin.com/in/ada', work_email: 'ada@acme.com' },
      { linkedin_url: 'linkedin.com/in/ada', work_email: 'ada@home.com' },
    ),
  ).toBe(true);
});

test('knows a person by name and company when nothing disagrees', () => {
  expect(isSame(ada, { name: 'ada lovelace', company: 'ACME' })).toBe(true);
  expect(isSame({ ...ada, work_email: 'ada@acme.com' }, ada)).toBe(true);
  expect(
    isSame({ ...ada, work_email: 'ada@acme.com' }, { ...ada, linkedin_url: 'linkedin.com/in/ada' }),
  ).toBe(true);
});

test('keeps namesakes with different LinkedIn addresses or emails apart', () => {
  expect(
    isSame(
      { ...ada, linkedin_url: 'linkedin.com/in/ada' },
      { ...ada, linkedin_url: 'linkedin.com/in/ada-2' },
    ),
  ).toBe(false);
  expect(
    isSame({ ...ada, work_email: 'ada@acme.com' }, { ...ada, work_email: 'ada2@acme.com' }),
  ).toBe(false);
});

test('keeps people without a shared key apart', () => {
  expect(isSame(ada, { name: 'Ada Lovelace', company: 'Other' })).toBe(false);
  expect(isSame({}, {})).toBe(false);
});
