import { expect, test } from 'vitest';
import {
  canLookUp,
  isLookupEndpointId,
  isSamePerson,
  lookupEndpointIds,
  providerCatalog,
  readListPriceMicros,
  totalPriceMicros,
} from '../src/index.ts';

test('adds up the price of every step', () => {
  expect(totalPriceMicros('work_email')).toBe(19_724);
  expect(totalPriceMicros('phone_number')).toBe(24_084);
  expect(totalPriceMicros('company_domain')).toBe(900);
  expect(totalPriceMicros('job_title')).toBe(4550);
});

test('uses every endpoint once', () => {
  const endpointIds = Object.values(providerCatalog)
    .flat()
    .map(({ endpointId }) => endpointId);
  expect(endpointIds).toEqual([...lookupEndpointIds]);
  expect(isLookupEndpointId('treg.people.email.find')).toBe(false);
  expect(readListPriceMicros('tomba.people.email.find')).toBe(8900);
});

test('knows which steps a lead can use', () => {
  const [first, second] = providerCatalog.work_email;
  const [finder, paidFinder] = providerCatalog.company_domain;
  if (!first || !second || !finder || !paidFinder) {
    throw new Error('The catalog has too few steps.');
  }
  const onlyLinkedin = { linkedin_url: 'https://linkedin.com/in/ada-example', company: '' };

  expect(canLookUp(first, onlyLinkedin)).toBe(true);
  expect(canLookUp(second, onlyLinkedin)).toBe(false);
  expect(canLookUp(second, { name: 'Ada Example', domain: 'acme.example' })).toBe(true);
  expect(canLookUp(second, { name: 'Ada', domain: 'acme.example' })).toBe(false);
  expect(canLookUp(finder, { company: 'HP' })).toBe(false);
  expect(canLookUp(paidFinder, { company: 'HP' })).toBe(true);
  expect(canLookUp(paidFinder, { company: 'n/a' })).toBe(false);
});

test.each([
  ['Ada Example', 'ada  EXAMPLE', true],
  ['Prof. José Marie Šmid', 'Jose Smid, MBA', true],
  ['Bob Example', 'Robert Example', false],
  ['Ada Example', 'Ada', false],
  ['Ada Example', '', false],
  ['Ada', 'Ada', false],
])('compares %j with %j', (asked, returned, isSame) => {
  expect(isSamePerson(asked, returned)).toBe(isSame);
});
