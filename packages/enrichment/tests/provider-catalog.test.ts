import { expect, test } from 'vitest';
import {
  isLookupEndpointId,
  isSamePerson,
  isSharedByColumns,
  listColumnSteps,
  lookupEndpointIds,
  providerCatalog,
  readListPriceMicros,
  totalPriceMicros,
  totalWithoutAnswerMicros,
} from '../src/index.ts';

test('adds up the price of every step', () => {
  expect(totalPriceMicros(listColumnSteps('work_email'))).toBe(19_724);
  expect(totalPriceMicros(listColumnSteps('phone_number'))).toBe(24_084);
  expect(totalPriceMicros(listColumnSteps('company_domain'))).toBe(900);
  expect(totalPriceMicros(listColumnSteps('job_title'))).toBe(4550);
  expect(totalPriceMicros(listColumnSteps('google_rating'))).toBe(2280);
  expect(totalPriceMicros(listColumnSteps('commercial_registration'))).toBe(0);
  expect(totalPriceMicros(listColumnSteps('founder_name'))).toBe(11_950);
  expect(totalPriceMicros(listColumnSteps('personal_email'))).toBe(66_650);
  expect(totalPriceMicros(listColumnSteps('monthly_visits'))).toBe(13_330);
  expect(totalPriceMicros(listColumnSteps('team_tools'))).toBe(5880);
});

test('names the price of a source that charges without an answer', () => {
  expect(totalWithoutAnswerMicros(listColumnSteps('work_email'))).toBe(0);
  expect(totalWithoutAnswerMicros(listColumnSteps('tools'))).toBe(0);
  expect(totalWithoutAnswerMicros(listColumnSteps('industry'))).toBe(740);
  expect(totalWithoutAnswerMicros(listColumnSteps('google_rating'))).toBe(2280);
  expect(totalWithoutAnswerMicros(listColumnSteps('meta_ads'))).toBe(1450);
  expect(totalWithoutAnswerMicros(listColumnSteps('founder_name'))).toBe(11_950);
  expect(totalWithoutAnswerMicros(listColumnSteps('personal_email'))).toBe(0);
});

test('uses every endpoint, and only lookups about a company for two columns', () => {
  const endpointIds = Object.values(providerCatalog)
    .flat()
    .map(({ endpointId }) => endpointId);
  const repeated = endpointIds.filter((id, index) => endpointIds.indexOf(id) !== index);
  expect([...new Set(endpointIds)].sort()).toEqual([...lookupEndpointIds].sort());
  expect(repeated).toEqual([
    'crawl4ai.companies.enrich',
    'quickenrich.people.search',
    'crawl4ai.people.search',
    'leadocean.people.search',
    'aviato.companies.founders',
  ]);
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
