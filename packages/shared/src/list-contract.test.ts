import { expect, test } from 'vitest';
import { createEmptyListSchema, createListSchema, listQuerySchema } from './list-contract.ts';

test('reads the filters of the lists page and ignores unknown ones', () => {
  expect(
    listQuerySchema.parse({ q: ' dach ', source: 'csv,live,x', run: 'paused', page: '2' }),
  ).toEqual({ q: 'dach', source: ['csv', 'live'], run: ['paused'], page: 2 });
  expect(listQuerySchema.parse({ sort: 'price', direction: 'up', page: '0', source: '' })).toEqual({
    q: '',
    source: [],
    run: [],
    page: 1,
  });
});

test('tells an empty list from a list with a source', () => {
  expect(createEmptyListSchema.safeParse({ name: 'Leads' }).success).toBe(true);
  expect(createEmptyListSchema.safeParse({ name: 'Leads', source: 'leads' }).success).toBe(false);
  expect(createListSchema.safeParse({ name: 'Leads', source: 'leads' }).success).toBe(false);
});
