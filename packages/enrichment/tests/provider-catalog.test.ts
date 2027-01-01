import { expect, test } from 'vitest';
import {
  isLookupEndpointId,
  isSamePerson,
  isSharedByColumns,
  lookupEndpointIds,
  providerCatalog,
  readListPriceMicros,
  totalPriceMicros,
  totalWithoutAnswerMicros,
} from '../src/index.ts';

test('adds up the price of every step', () => {
  expect(totalPriceMicros('work_email')).toBe(19_724);
  expect(totalPriceMicros('phone_number')).toBe(24_084);
  expect(totalPriceMicros('company_domain')).toBe(900);
  expect(totalPriceMicros('job_title')).toBe(4550);
  expect(totalPriceMicros('google_rating')).toBe(2280);
  expect(totalPriceMicros('commercial_registration')).toBe(0);
});

test('names the price of a source that charges without an answer', () => {
  expect(totalWithoutAnswerMicros('work_email')).toBe(0);
  expect(totalWithoutAnswerMicros('tools')).toBe(0);
  expect(totalWithoutAnswerMicros('industry')).toBe(740);
  expect(totalWithoutAnswerMicros('google_rating')).toBe(2280);
  expect(totalWithoutAnswerMicros('meta_ads')).toBe(1450);
});

test('uses every endpoint, and only the company lookup for two columns', () => {
  const endpointIds = Object.values(providerCatalog)
    .flat()
    .map(({ endpointId }) => endpointId);
  const repeated = endpointIds.filter((id, index) => endpointIds.indexOf(id) !== index);
  expect([...new Set(endpointIds)]).toEqual([...lookupEndpointIds]);
  expect(repeated).toEqual(['crawl4ai.companies.enrich']);
  expect(lookupEndpointIds.filter(isSharedByColumns)).toEqual(repeated);
  expect(isLookupEndpointId('treg.people.email.find')).toBe(false);
  expect(readListPriceMicros('tomba.people.email.find')).toBe(8900);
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
