import { expect, test } from 'vitest';
import { countries } from './countries.ts';
import {
  findTechnology,
  findTechnologyName,
  gulfCountries,
  menaCountries,
  technologies,
  technologySchema,
  technologySlugs,
} from './technology-catalog.ts';
import { findToolName, toolSlugs } from './tool-catalog.ts';

const codes = new Set(countries.map(({ code }) => code));

test('every technology can be told apart and searched for', () => {
  expect(new Set(technologySlugs).size).toBe(technologies.length);
  for (const { slug, searchTerms, searchMode, homeCountries } of technologies) {
    expect(slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(searchTerms).toHaveLength(1);
    expect(searchMode).toBe(/[/-]/.test(searchTerms.join()) ? 'strict_entry' : 'entry');
    expect(homeCountries.filter((code) => !codes.has(code))).toEqual([]);
  }
  const terms = technologies.flatMap(({ searchTerms }) => searchTerms);
  expect(new Set(terms).size).toBe(terms.length);
});

test('finds a technology by its slug', () => {
  expect(findTechnology('salla')).toMatchObject({ name: 'Salla', arabicName: 'سلة' });
  expect(findTechnology('zid')).toMatchObject({ arabicName: 'زد', homeCountries: ['SA'] });
  expect(findTechnology('tabby')).toMatchObject({ arabicName: 'تابي', category: 'installments' });
  expect(findTechnology('storeep')).toMatchObject({ name: 'Storeep', category: 'store' });
  expect(findTechnology('unknown')).toBeUndefined();
  expect([findTechnologyName('zid'), findTechnologyName('unknown')]).toEqual(['Zid', 'unknown']);
  expect(technologySchema.safeParse('unknown').success).toBe(false);
});

test('the Gulf is a part of MENA, and all of it exists', () => {
  expect(menaCountries).toHaveLength(18);
  expect(gulfCountries.filter((code) => !menaCountries.includes(code))).toEqual([]);
  expect(menaCountries.filter((code) => !codes.has(code))).toEqual([]);
});

test('no tool has the name of a technology, so that a website never lists one twice', () => {
  const names = new Set(technologySlugs.map(findTechnologyName));
  expect(toolSlugs.map(findToolName).filter((name) => names.has(name))).toEqual([]);
});
