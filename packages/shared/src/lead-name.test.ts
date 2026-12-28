import { expect, test } from 'vitest';
import { findLeadName } from './lead-name.ts';

test('a lead without a name goes by its company, then its domain', () => {
  const company = { company: 'متجر النور', company_domain: 'noor.example' };
  expect(findLeadName({ name: 'Ruth Okafor', ...company })).toBe('Ruth Okafor');
  expect(findLeadName({ name: ' ', ...company })).toBe('متجر النور');
  expect(findLeadName({ ...company, company: null })).toBe('noor.example');
  expect(findLeadName({})).toBe('');
});
