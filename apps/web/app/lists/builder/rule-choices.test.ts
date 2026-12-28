import { expect, test } from 'vitest';
import { addValues, labelValue, listChoices, splitValues } from './rule-choices.ts';

const facts = {
  industries: ['Machinery'],
  lists: [{ id: '0193b4c0-0000-7000-8000-000000000001', name: 'Trade show contacts' }],
};

test('splits pasted text on commas and line breaks', () => {
  expect(splitValues(' Buyer, Head of Sales\r\nChef,,\n')).toEqual([
    'Buyer',
    'Head of Sales',
    'Chef',
  ]);
});

test('drops repeated values, ignoring case, and stops at 25', () => {
  const titles = listChoices('people', 'job_title', facts);

  expect(addValues(['Buyer'], ['buyer', 'Chef', 'CHEF'], titles).values).toEqual(['Buyer', 'Chef']);
  const many = Array.from({ length: 30 }, (_, index) => `Title ${index}`);
  expect(addValues([], many, titles).values).toHaveLength(25);
});

test('accepts only listed countries and industries for new people', () => {
  const countries = listChoices('people', 'country', facts);
  const industries = listChoices('people', 'industry', facts);

  expect(addValues([], ['germany', 'DE', 'AUT', 'Atlantis'], countries)).toEqual({
    values: ['Germany', 'Austria'],
    unknown: ['Atlantis'],
  });
  expect(addValues([], ['Packaging & Containers', 'Packaging'], industries)).toEqual({
    values: ['packaging & containers'],
    unknown: ['Packaging'],
  });
  expect(labelValue('industry', 'packaging & containers', industries)).toBe(
    'Packaging & Containers',
  );
});

test('suggests the industries of your leads, and allows others', () => {
  const industries = listChoices('leads', 'industry', facts);

  expect(addValues([], ['machinery', 'Bakeries'], industries)).toEqual({
    values: ['Machinery', 'Bakeries'],
    unknown: [],
  });
});

test('names the lists of a rule, also when one is gone', () => {
  const lists = listChoices('leads', 'list', facts);
  const [value = ''] = addValues([], ['trade show contacts'], lists).values;

  expect(labelValue('list', value, lists)).toBe('Trade show contacts');
  expect(labelValue('list', '0193b4c0-0000-7000-8000-000000000002', lists)).toBe('Deleted list');
});
