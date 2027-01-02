import { guessColumns } from '@swift-wing/shared';
import type { ExistingColumn, ImportCheck } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import {
  findImportProblems,
  hasImportProblem,
  listTargets,
  readChosenColumns,
  startChoices,
} from './choose-columns.ts';

const withoutAgreement = {
  holdsAnswers: false,
  holdsDates: false,
  noCount: 0,
  refusalCount: 0,
  unclearDate: null,
};
const check: ImportCheck = {
  rowCount: 2,
  columns: [
    {
      index: 0,
      header: 'full_name',
      example: 'Ada',
      target: { kind: 'field', field: 'name' },
      ...withoutAgreement,
    },
    {
      index: 1,
      header: 'surname',
      example: '',
      target: { kind: 'name_part', part: 'last' },
      ...withoutAgreement,
    },
    {
      index: 2,
      header: 'partner',
      example: '',
      target: { kind: 'new', name: 'Partner' },
      ...withoutAgreement,
    },
    { index: 3, header: '', example: '', target: null, ...withoutAgreement },
  ],
};
const notes: ExistingColumn = {
  id: '0193b4c0-0000-7000-8000-000000000001',
  name: 'Notes',
  field: null,
};
const phone: ExistingColumn = {
  id: '0193b4c0-0000-7000-8000-000000000002',
  name: 'Phone',
  field: 'phone',
};

test('starts with the guesses and a readable list name', () => {
  expect(startChoices('partner-referrals_2026.final.csv', check)).toEqual({
    name: 'Partner referrals 2026.final',
    keys: ['field-name', 'last', 'new', 'leave-out'],
    purpose: null,
    order: null,
    how: '',
    ignored: [],
    withoutDate: false,
  });
  expect(startChoices(`${'a'.repeat(300)}.csv`, check).name).toHaveLength(200);
});

test('offers the fields and columns of the list first, then new columns and leaving out', () => {
  const labels = listTargets({ header: 'first_note', index: 0, target: null }, [notes, phone]).map(
    ({ label }) => label,
  );

  expect(labels[0]).toBe('Phone');
  expect(labels.slice(-5)).toEqual([
    'First name',
    'Last name',
    'Notes',
    'New column, First note',
    'Leave out',
  ]);
});

test('sends only the columns that go somewhere', () => {
  const keys = ['field-name', 'leave-out', `column-${notes.id}`, 'new'];

  expect(readChosenColumns(check.columns, { keys }, [notes])).toEqual([
    { index: 0, target: { kind: 'field', field: 'name' } },
    { index: 2, target: { kind: 'column', columnId: notes.id } },
    { index: 3, target: { kind: 'new', name: 'Column 4' } },
  ]);
});

test('finds what keeps an import from starting', () => {
  const find = (keys: string[], name: string | null = 'Leads') =>
    findImportProblems(readChosenColumns(check.columns, { keys }, []), {
      existingColumns: [],
      name,
    });

  expect(find(['leave-out', 'leave-out', 'new', 'leave-out'], ' ')).toEqual({
    name: 'Enter a list name.',
    general: [
      'Choose which column is the name.',
      'Choose which column is the company or its website.',
    ],
    columns: new Map(),
  });
  expect(find(['field-name', 'field-name', 'field-company', 'leave-out']).columns).toEqual(
    new Map([
      [0, 'Name is used twice.'],
      [1, 'Name is used twice.'],
    ]),
  );
  expect(hasImportProblem(find(['field-name', 'leave-out', 'field-company', 'new'], null))).toBe(
    false,
  );
});

test('a new column keeps the name of the check, so it conflicts with the column of the list', () => {
  const agreement: ExistingColumn = {
    id: '0193b4c0-0000-7000-8000-000000000003',
    name: 'Agreement source',
    field: 'ads_agreement',
  };
  const headers = ['Name', 'Company', 'agreement-source'];
  const existingColumns = [agreement];
  const targets = guessColumns({ headers, rows: [], existingColumns });
  const columns = headers.map((header, index) => ({
    ...{ header, index, example: '', ...withoutAgreement },
    target: targets[index] ?? null,
  }));
  const { keys } = startChoices('leads.csv', { rowCount: 1, columns });
  const find = (chosen: readonly string[]) =>
    findImportProblems(readChosenColumns(columns, { keys: chosen }, existingColumns), {
      existingColumns,
      name: null,
    }).columns;

  expect(find(keys)).toEqual(new Map([[2, 'Agreement source is used twice.']]));
  expect(find(['field-name', 'field-company', 'field-ads_agreement'])).toEqual(new Map());
  expect(find(['field-name', 'field-company', 'leave-out'])).toEqual(new Map());
});
