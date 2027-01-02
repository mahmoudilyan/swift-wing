import { expect, test } from 'vitest';
import { createLeadKeyIndex } from './lead-key-index.ts';
import { companyKeys, leadKeys } from './lead-keys.ts';
import type { LeadValues } from './lead-keys.ts';

const ada = { name: 'Ada Lovelace', company: 'Acme Inc.' };

function isSame(left: LeadValues, right: LeadValues) {
  const answers = [
    [left, right],
    [right, left],
  ].map(([known = {}, wanted = {}]) => {
    const index = createLeadKeyIndex<string>();
    index.add('known', leadKeys(known));
    return index.find(leadKeys(wanted)) !== undefined;
  });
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
  expect(leadKeys({ name: 'n/a', company: 'Acme', company_domain: 'acme' })).toEqual([]);
  expect(leadKeys({ name: 'Ada', company: '-', work_email: 'ada@', linkedin_url: null })).toEqual(
    [],
  );
});

test('reads an email with a space inside it, as an audience does', () => {
  expect(leadKeys({ work_email: ' Ada @acme.com' })).toEqual([
    { kind: 'email', key: 'ada@acme.com' },
  ]);
  expect(isSame({ work_email: 'ada @acme.com' }, { work_email: 'ada@acme.com' })).toBe(true);
});

test('makes no key that is too long for the database to index', () => {
  const kindsOf = (lead: LeadValues) => leadKeys(lead).map(({ kind }) => kind);

  expect(kindsOf({ name: 'Ada', company: 'a'.repeat(496) })).toEqual(['name_company']);
  expect(kindsOf({ name: 'Ada', company: 'a'.repeat(497) })).toEqual([]);
  expect(kindsOf({ linkedin_url: `linkedin.com/in/${'a'.repeat(501)}` })).toEqual([]);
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

test('a company is known by its domain', () => {
  const company = { company: 'Acme', company_domain: 'https://www.acme.com/en' };
  expect(leadKeys(company)).toEqual([{ kind: 'company_domain', key: 'acme.com' }]);
  expect(isSame(company, { company: 'Acme Trading', company_domain: 'acme.com' })).toBe(true);
  expect(
    isSame(
      { company: 'Shop A', company_domain: 'shop-a.zid.store' },
      { company: 'Shop A', company_domain: 'shop-b.zid.store' },
    ),
  ).toBe(false);
});

test('stores that share a host stay apart', () => {
  const read = (domain: string) => companyKeys({ company_domain: domain }).map(({ key }) => key);
  expect(read('https://salla.sa/Rose-Shop?lang=ar')).toEqual(['salla.sa/rose-shop']);
  expect(read('salla.sa')).toEqual(['salla.sa']);
  expect(read('www.shop-a.zid.store/products')).toEqual(['shop-a.zid.store']);
  expect(read('-')).toEqual([]);
  expect(
    isSame({ company_domain: 'salla.sa/shop-a' }, { company_domain: 'https://salla.sa/shop-b' }),
  ).toBe(false);
});

test.each([
  { name: 'Ada Lovelace' },
  { work_email: 'ada@acme.com' },
  { linkedin_url: 'linkedin.com/in/ada' },
  { work_email: 'ada@' },
])('a company never becomes the person with %j who works there', (person) => {
  const company = { company: 'Acme', company_domain: 'acme.com' };
  expect(leadKeys({ ...company, ...person }).map(({ kind }) => kind)).not.toContain(
    'company_domain',
  );
  expect(isSame(company, { ...company, ...person })).toBe(false);
});
