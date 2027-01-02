import { expect, test } from 'vitest';
import {
  findAgreementColumns,
  findAgreementProblems,
  readAgreementFacts,
} from './agreement-columns.ts';
import type { AgreementAnswers, DescribedColumn } from './agreement-columns.ts';
import type { ExistingColumn } from './guess-columns.ts';
import type { ColumnTarget } from './list-contract.ts';

const columnId = '0193b4c0-0000-7000-8000-000000000001';
const dateField: ColumnTarget = { kind: 'field', field: 'agreed_to_ads_on' };
const answerField: ColumnTarget = { kind: 'field', field: 'ads_agreement' };
const ownColumn = (name: string): ColumnTarget => ({ kind: 'new', name });

function describe(
  index: number,
  header: string,
  target: ColumnTarget,
  values: readonly string[] = ['2026-04-03'],
): DescribedColumn {
  return { index, header, target, ...readAgreementFacts(values) };
}

function find(columns: DescribedColumn[], existingColumns: readonly ExistingColumn[] = []) {
  return findAgreementColumns(columns, existingColumns);
}

const open: AgreementAnswers = { purpose: null, order: null, how: null };

test.each([
  ['consent date'],
  ['Consent_Date'],
  ['opt-in date'],
  ['Newsletter opt-in date'],
  ['OPTIN_TIME'],
  ['Opted in on'],
  ['Marketing consent at'],
  ['تاريخ الموافقة'],
  ['Agreed on'],
  ['Ad consent date'],
  ['Consent date, not for ads'],
])('asks what people agreed to for a column named %s', (header) => {
  expect(find([describe(3, header, ownColumn(header))]).asked).toEqual([3]);
  expect(find([describe(3, header, { kind: 'column', columnId })]).asked).toEqual([3]);
  expect(find([describe(3, header, dateField)])).toMatchObject({ asked: [3], dateAt: 3 });
});

test.each([
  ['Agreed to ads on'],
  ['ads_consent_date'],
  ['Ads opt-in date'],
  ['Agreement to ads date'],
  ['تاريخ الموافقة على الإعلانات'],
])('does not ask when the column says ads: %s', (header) => {
  expect(find([describe(3, header, dateField)])).toMatchObject({ asked: [], dateAt: 3 });
});

test.each([['Created at'], ['Signed up'], ['Last ad seen on'], ['']])(
  'asks for any other column that somebody takes for the date: %s',
  (header) => {
    expect(find([describe(0, header, ownColumn('X'))]).asked).toEqual([]);
    expect(find([describe(0, header, dateField)]).asked).toEqual([0]);
  },
);

test('asks for consent without a date in its name only when it holds a date', () => {
  const ask = (values: string[]) =>
    find([describe(0, 'Consent', ownColumn('Consent'), values)]).asked;

  expect(ask(['Yes', 'No', ''])).toEqual([]);
  expect(ask(['', '2026-04-03'])).toEqual([0]);
  expect(ask(['03/04/2026'])).toEqual([0]);
});

test('asks for the agreement column of a list under any name that somebody gave it', () => {
  const existingColumns: ExistingColumn[] = [
    { id: columnId, name: 'Signed', field: 'agreed_to_ads_on' },
  ];

  expect(find([describe(0, 'signed', ownColumn('Signed'))], existingColumns).asked).toEqual([0]);
  expect(find([describe(0, 'Signed', dateField)], existingColumns).asked).toEqual([0]);
  expect(find([describe(0, 'When', { kind: 'column', columnId })], existingColumns)).toMatchObject({
    asked: [0],
    dateAt: 0,
  });
});

test('asks for a file column that goes to a consent date of the list', () => {
  const existingColumns = [{ id: columnId, name: 'Consent date', field: null }];

  expect(find([describe(0, 'When', { kind: 'column', columnId })], existingColumns).asked).toEqual([
    0,
  ]);
});

test('knows every column about the agreement, so that only emails can leave them out', () => {
  const existingColumns: ExistingColumn[] = [
    { id: columnId, name: 'Proof', field: 'ads_agreement' },
  ];
  const columns = [
    describe(0, 'Name', { kind: 'field', field: 'name' }),
    describe(1, 'Consent date', ownColumn('Consent date')),
    describe(2, 'Consent source', ownColumn('Consent source'), ['Newsletter form']),
    describe(3, 'Where', answerField, ['Newsletter form']),
    describe(4, 'proof', ownColumn('Proof'), ['Newsletter form']),
    describe(5, 'Agreed to ads on', dateField),
    describe(6, 'Notes', ownColumn('Notes'), ['Met in May']),
  ];

  expect(find(columns, existingColumns).about).toEqual([1, 2, 3, 4, 5]);
});

test('an unclear date needs an order only when no other date in the column decides it', () => {
  const read = (...values: string[]) => {
    const { order, unclearDate } = readAgreementFacts(values);
    return [order, unclearDate];
  };

  expect(read('', '2026-04-03', '04/04/2026', 'yes')).toEqual([null, null]);
  expect(read('03/04/2026', ' 05/06/2026')).toEqual([null, '03/04/2026']);
  expect(read('03/04/2026', '13/04/2026')).toEqual(['day_first', null]);
  expect(read('03/04/2026', '04/13/2026')).toEqual(['month_first', null]);
  expect(read('13/04/2026', '04/13/2026')).toEqual([null, null]);
  expect(read('13/04/2026', '03/04/2026', '04/13/2026')).toEqual([null, '03/04/2026']);
  expect(read('٠٣/٠٤/٢٠٢٦')).toEqual([null, '٠٣/٠٤/٢٠٢٦']);
});

test('says what is missing, one question after the other', () => {
  const columns = [describe(1, 'Consent date', dateField, ['03/04/2026'])];
  const problems = (answers: Partial<AgreementAnswers>) =>
    findAgreementProblems(columns, find(columns), { ...open, ...answers });

  expect(problems({})).toEqual({ purpose: 'Choose what they agreed to.' });
  expect(problems({ purpose: 'emails' })).toEqual({});
  expect(problems({ purpose: 'ads' })).toEqual({
    order: 'Choose how to read this date.',
    how: 'Say how they agreed.',
  });
  expect(problems({ purpose: 'ads', order: 'day_first', how: ' ' })).toEqual({
    how: 'Say how they agreed.',
  });
  expect(problems({ purpose: 'ads', order: 'day_first', how: 'Yes' })).toEqual({
    how: 'Yes or no is not enough. Say how they agreed.',
  });
  expect(problems({ purpose: 'ads', order: 'day_first', how: 'Tick box' })).toEqual({});
});

test('needs no typed answer when a column holds the answers', () => {
  const problems = (answers: readonly string[], how: string | null = null) => {
    const columns = [
      describe(1, 'Agreed to ads on', dateField),
      describe(2, 'How they agreed to ads', answerField, answers),
    ];
    return findAgreementProblems(columns, find(columns), { ...open, how });
  };

  expect(problems(['', 'Tick box'])).toEqual({});
  expect(problems(['', 'Yes'])).toEqual({ how: 'Say how they agreed.' });
  expect(problems(['', 'Yes'], 'Tick box')).toEqual({});
  expect(problems(['Tick box'], 'yes')).toEqual({
    how: 'Yes or no is not enough. Say how they agreed.',
  });
});

test('only emails keeps an email or a name whose column mentions consent', () => {
  const columns = [
    describe(0, 'Opt-in email', { kind: 'field', field: 'work_email' }, ['ada@acme.example']),
    describe(1, 'Opt-in first name', { kind: 'name_part', part: 'first' }, ['Ada']),
    describe(2, 'Consent date', { kind: 'field', field: 'phone' }),
  ];

  expect(find(columns).about).toEqual([2]);
});

test('asks nothing about a file without an agreement', () => {
  const columns = [
    describe(0, 'Created at', ownColumn('Created at'), ['03/04/2026']),
    describe(1, 'How', answerField, ['Tick box']),
  ];

  expect(find(columns)).toEqual({ asked: [], about: [1], dateAt: null, answerAt: 1 });
  expect(findAgreementProblems(columns, find(columns), open)).toEqual({});
});
