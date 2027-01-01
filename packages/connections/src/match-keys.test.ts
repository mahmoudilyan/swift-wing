import { describe, expect, test } from 'vitest';
import type { LeadDetails } from './ad-platform.ts';
import {
  hashDetail,
  keepMatchWays,
  normalizeEmail,
  normalizeGoogleEmail,
  normalizePhone,
  readIdentifiers,
  readMemberKey,
  splitPersonName,
  toGoogleDetails,
  toLinkedinDetails,
  toMetaDetails,
} from './match-keys.ts';

const noDetails: LeadDetails = {
  name: undefined,
  company: undefined,
  jobTitle: undefined,
  email: undefined,
  phone: undefined,
  countryCode: undefined,
};

const ada: LeadDetails = {
  name: 'Ada  Mary Lovelace',
  company: ' Analytical Engines ',
  jobTitle: 'Founder',
  email: ' Ada.L+work@Gmail.com ',
  phone: '030 123456',
  countryCode: 'de',
};

function convert(platform: typeof toMetaDetails, change: Partial<LeadDetails>) {
  return platform({ lead: { ...noDetails, ...change }, memberId: 'member-1' });
}

describe('hashes', () => {
  test('match the examples Meta documents', () => {
    expect(convert(toMetaDetails, { email: ' Mary@Example.com ' })?.emailHash).toBe(
      'f1904cf1a9d73a55fa5de0ac823c4403ded71afd4c3248d00bdcd0866552bb79',
    );
    expect(hashDetail('15559876543')).toBe(
      '1ef970831d7963307784fa8688e8fce101a15685d62aa765fed23f3a2c576a4e',
    );
    expect(convert(toMetaDetails, { phone: '+1 (212) 555-0123' })?.phoneHash).toBe(
      hashDetail('12125550123'),
    );
  });

  test('of one phone number differ between Meta and Google', () => {
    const meta = convert(toMetaDetails, { phone: '030 123456', countryCode: 'DE' });
    const google = convert(toGoogleDetails, { phone: '030 123456', countryCode: 'DE' });
    expect(meta?.phoneHash).toBe(hashDetail('4930123456'));
    expect(google?.phoneHash).toBe(hashDetail('+4930123456'));
  });
});

describe('emails', () => {
  test.each([
    [' Ada@Example.COM ', 'ada@example.com'],
    ['ada @ example.com', 'ada@example.com'],
    ['ada.l+work@gmail.com', 'ada.l+work@gmail.com'],
    ['not an email', undefined],
    ['', undefined],
    [undefined, undefined],
  ])('%j becomes %j', (value, expected) => {
    expect(normalizeEmail(value)).toBe(expected);
  });

  test.each([
    ['cloudy.sanfrancisco+shopping@gmail.com', 'cloudysanfrancisco@gmail.com'],
    ['A.B@googlemail.com', 'ab@googlemail.com'],
    ['user.name+NYC@Example.com', 'user.name+nyc@example.com'],
  ])('%j becomes %j for Google', (value, expected) => {
    expect(normalizeGoogleEmail(value)).toBe(expected);
  });
});

describe('phones', () => {
  test.each([
    ['(800) 555-0100', 'US', '+18005550100'],
    ['+49 30 123456', undefined, '+4930123456'],
    ['0049 30 123456', 'DE', '+4930123456'],
    ['00966500000101', 'US', '+966500000101'],
    ['966500000101', 'US', '+966500000101'],
    ['٠٥٠٠٠٠٠١٠١', 'SA', '+966500000101'],
    ['11987654321', 'BR', '+5511987654321'],
    ['+1 (555) 987-6543', undefined, undefined],
    ['+966 50 000', 'SA', undefined],
    ['0500000101', 'US', undefined],
    ['030 123456', undefined, undefined],
    ['030 123456', 'Germany', undefined],
    ['12', 'DE', undefined],
    ['call me', 'DE', undefined],
  ])('%j in %j becomes %j', (value, country, expected) => {
    expect(normalizePhone(value, country)).toBe(expected);
  });
});

test('splits a name at its last word', () => {
  expect(splitPersonName(' Ada  Mary Lovelace ')).toEqual({
    firstName: 'Ada Mary',
    lastName: 'Lovelace',
  });
  expect(splitPersonName('Ada')).toBeUndefined();
  expect(splitPersonName(undefined)).toBeUndefined();
});

describe('LinkedIn details', () => {
  test('hold the hashed email with name, company, title and country as they are', () => {
    expect(toLinkedinDetails({ lead: ada, memberId: 'member-1' })).toEqual({
      memberId: 'member-1',
      emailHash: hashDetail('ada.l+work@gmail.com'),
      phoneHash: undefined,
      firstName: 'Ada Mary',
      lastName: 'Lovelace',
      company: 'Analytical Engines',
      jobTitle: 'Founder',
      countryCode: 'DE',
    });
  });

  test.each([
    ['xk', 'XK'],
    [' de ', 'DE'],
    ['Germany', undefined],
  ])('write the country %j as %j', (countryCode, expected) => {
    const lead = { name: 'Ada Lovelace', company: 'Engines', countryCode };
    expect(convert(toLinkedinDetails, lead)?.countryCode).toBe(expected);
  });

  test('need an email, or a name of two words and a company', () => {
    expect(convert(toLinkedinDetails, { name: 'Ada Lovelace' })).toBeUndefined();
    expect(convert(toLinkedinDetails, { name: 'Ada', company: 'Engines' })).toBeUndefined();
    expect(convert(toLinkedinDetails, { phone: '+4930123456' })).toBeUndefined();
    expect(convert(toLinkedinDetails, { name: 'Ada Lovelace', company: 'Engines' })).toBeDefined();
  });

  test('never hold a readable email', () => {
    const work = { name: 'Ada Lovelace', company: 'Engines', email: 'ada@example.com' };
    for (const change of [
      { name: 'Ada ada@example.com' },
      { name: 'Ada (ada@example.com) Lovelace' },
      { company: 'ada@example.com' },
      { jobTitle: 'Founder, ada@example.com' },
    ]) {
      const details = convert(toLinkedinDetails, { ...work, ...change });
      expect(details?.emailHash).toBe(hashDetail('ada@example.com'));
      expect(JSON.stringify(details)).not.toContain('@');
    }
    const titled = convert(toLinkedinDetails, { ...work, jobTitle: 'ada@example.com' });
    expect(titled).toMatchObject({ firstName: 'Ada', company: 'Engines', jobTitle: undefined });
  });

  test('keep to the lengths LinkedIn takes', () => {
    const details = convert(toLinkedinDetails, {
      name: 'Ada Lovelace',
      company: 'c'.repeat(60),
      jobTitle: 't'.repeat(120),
    });
    expect(details?.company).toHaveLength(50);
    expect(details?.jobTitle).toHaveLength(100);
    const longName = { name: `Ada ${'l'.repeat(36)}`, company: 'Engines' };
    expect(convert(toLinkedinDetails, longName)).toBeUndefined();
    expect(convert(toLinkedinDetails, { ...longName, email: 'ada@example.com' })).toMatchObject({
      firstName: undefined,
      company: undefined,
    });
  });
});

test('Meta and Google get nothing but hashes', () => {
  for (const toDetails of [toMetaDetails, toGoogleDetails]) {
    expect(convert(toDetails, { name: 'Ada Lovelace', company: 'Engines' })).toBeUndefined();
    const { memberId, emailHash, phoneHash, ...rest } =
      toDetails({ lead: ada, memberId: 'member-1' }) ?? {};
    expect(memberId).toBe('member-1');
    expect([emailHash, phoneHash]).toEqual([
      expect.stringMatching(/^[0-9a-f]{64}$/),
      expect.stringMatching(/^[0-9a-f]{64}$/),
    ]);
    expect(Object.values(rest).filter((value) => value !== undefined)).toEqual([]);
  }
});

test('keeps only the ticked ways of matching', () => {
  const emailOnly = keepMatchWays(ada, { email: true, phone: false, nameAndCompany: false });
  expect(toLinkedinDetails({ lead: emailOnly, memberId: 'member-1' })).toMatchObject({
    emailHash: hashDetail('ada.l+work@gmail.com'),
    firstName: undefined,
    company: undefined,
    jobTitle: undefined,
    countryCode: undefined,
  });
  const nameOnly = keepMatchWays(ada, { email: false, phone: false, nameAndCompany: true });
  expect(toMetaDetails({ lead: nameOnly, memberId: 'member-1' })).toBeUndefined();
});

describe('member keys', () => {
  test('prefer the email, then the phone, then name and company', () => {
    const meta = toMetaDetails({ lead: ada, memberId: 'member-1' });
    const byPhone = convert(toMetaDetails, { phone: '+4930123456' });
    const byName = convert(toLinkedinDetails, { name: 'Ada Lovelace', company: 'Engines' });
    expect(meta && readMemberKey(meta)).toBe(meta?.emailHash);
    expect(byPhone && readMemberKey(byPhone)).toBe(byPhone?.phoneHash);
    expect(byName && readMemberKey(byName)).toMatch(/^[0-9a-f]{64}$/);
    expect(meta && readIdentifiers(meta)).toEqual([meta?.emailHash, meta?.phoneHash]);
  });

  test('are the same for one person written in two ways', () => {
    const first = convert(toLinkedinDetails, { name: 'Ada Lovelace', company: 'Engines' });
    const second = convert(toLinkedinDetails, { name: 'ADA  lovelace', company: ' engines ' });
    const other = convert(toLinkedinDetails, { name: 'Ada Lovelace', company: 'Looms' });
    expect(first && readMemberKey(first)).toBe(second && readMemberKey(second));
    expect(first && readMemberKey(first)).not.toBe(other && readMemberKey(other));
  });
});
