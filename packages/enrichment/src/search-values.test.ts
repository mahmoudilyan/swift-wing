import { expect, test } from 'vitest';
import { searchCountries, searchIndustries } from './search-values.ts';

test('lists every ISO country once, sorted by name', () => {
  expect(searchCountries).toHaveLength(249);
  expect(new Set(searchCountries.map(({ code }) => code)).size).toBe(249);
  const names = searchCountries.map(({ name }) => name);
  expect(new Set(names).size).toBe(249);
  expect(names).toEqual(names.toSorted((left, right) => left.localeCompare(right, 'en')));
});

test('lists the industries with readable labels', () => {
  expect(searchIndustries).toHaveLength(147);
  const labels = new Map(searchIndustries.map(({ value, label }) => [value, label]));
  expect(labels.get('packaging & containers')).toBe('Packaging & Containers');
  expect(labels.get('airlines/aviation')).toBe('Airlines/Aviation');
  expect(labels.get('glass, ceramics & concrete')).toBe('Glass, Ceramics & Concrete');
});
