import { expect, test } from 'vitest';
import { lookupEndpointIds, nameSource } from './index.ts';

test('names every source, and never the service it is reached through', () => {
  const names = lookupEndpointIds.map(nameSource);
  expect(names).not.toContain(null);
  expect(names.join(' ')).not.toMatch(/treg/i);
  expect(nameSource('forager.people.email.find.personal')).toBe('Forager');
  expect(nameSource('website')).toBe('Website');
});

test('has no name for a source it does not know', () => {
  expect(nameSource('unknown.people.search')).toBeNull();
  expect(nameSource(null)).toBeNull();
});
