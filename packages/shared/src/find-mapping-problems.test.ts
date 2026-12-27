import { expect, test } from 'vitest';
import { findMappingProblems } from './find-mapping-problems.ts';
import type { LeadField } from './lead-fields.ts';
import type { ImportColumn } from './list-contract.ts';

function field(index: number, name: LeadField): ImportColumn {
  return { index, target: { kind: 'field', field: name } };
}

function part(index: number, name: 'first' | 'last'): ImportColumn {
  return { index, target: { kind: 'name_part', part: name } };
}

function fresh(index: number, name: string): ImportColumn {
  return { index, target: { kind: 'new', name } };
}

test('accepts a name with a company or a website', () => {
  expect(findMappingProblems({ columns: [field(0, 'name'), field(1, 'company')] })).toEqual([]);
  expect(findMappingProblems({ columns: [part(0, 'last'), field(3, 'company_domain')] })).toEqual(
    [],
  );
});

test('asks for the name and for the company or its website', () => {
  expect(findMappingProblems({ columns: [fresh(0, 'Notes')] })).toEqual([
    { index: null, message: 'Choose which column is the name.' },
    { index: null, message: 'Choose which column is the company or its website.' },
  ]);
});

test('names both columns that go to the same place', () => {
  const columns = [field(0, 'name'), field(1, 'company'), field(2, 'name')];

  expect(findMappingProblems({ columns })).toEqual([
    { index: 0, message: 'Name is used twice.' },
    { index: 2, message: 'Name is used twice.' },
  ]);
});

test('refuses a new column with the name of another imported or existing column', () => {
  const id = '019f0000-0000-7000-8000-000000000000';
  const columns = [field(0, 'name'), field(1, 'company'), fresh(2, 'NAME '), fresh(3, 'notes')];
  const existingColumns = [{ id, name: 'Notes', field: null }];

  expect(findMappingProblems({ columns, existingColumns }).map(({ index }) => index)).toEqual([
    2, 3,
  ]);
  const into: ImportColumn = { index: 3, target: { kind: 'column', columnId: id } };
  expect(findMappingProblems({ columns: [...columns.slice(0, 2), into], existingColumns })).toEqual(
    [],
  );
});

test('refuses the whole name together with a part of it', () => {
  const columns = [field(0, 'name'), part(1, 'first'), field(2, 'company')];

  expect(findMappingProblems({ columns })).toEqual([
    { index: 1, message: 'Use Name, or First name and Last name.' },
  ]);
});
