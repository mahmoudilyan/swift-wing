import { expect, test } from 'vitest';
import {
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
