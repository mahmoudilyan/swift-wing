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
  ['Opted into our list on'],
  ['End user consent date'],
  ['Marketing consent at'],
  ['تاريخ الموافقة'],
  ['Agreed on'],
  ['Date agreed'],
  ['Agreed to emails on'],
  ['Permission since'],
  ['تاريخ الإذن'],
  ['consentTimestamp'],
  ['Ad consent date'],
  ['Consent date, not for ads'],
  ['Agreed to ads (newsletter only) on'],
  ['Agreed to ads in online orders'],
  ['Email advertising consent date'],
  ['Consent to advertising emails (date)'],
  ['SMS advertising consent date'],
  ['Newsletter & advertising opt-in time'],
  ['تاريخ الموافقة على الرسائل الإعلانية'],
  ['تاريخ الموافقة على استقبال الإعلانات عبر البريد'],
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
  ['adsConsentDate'],
  ['Consent to ads on social networks since'],
  ['تاريخ الموافقة على الإعلانات'],
])('does not ask when the column says ads: %s', (header) => {
  expect(find([describe(3, header, dateField)])).toMatchObject({ asked: [], dateAt: 3 });
});

test.each([
  ['Ads consent withdrawn on'],
  ['Ads consent revoked date'],
  ['Consent to ads declined on'],
  ['Ads consent declined at'],
  ['Ads consent denied date'],
  ['Ads consent expired on'],
  ['Ads consent expires on'],
  ['Ads consent expiry date'],
  ['Ads consent valid until'],
  ['Ads consent end date'],
  ['Agreement to ads ended on'],
  ['Opt-in to ads cancelled at'],
  ['Ads opt-in cancelled on'],
  ['Withdrew consent to ads on'],
  ['Ads permission removed at'],
  ["Didn't agree to ads (date)"],
  ['Ads consent not given on'],
  ['No consent date'],
  ['Do not consent since'],
  ['Consent withdrawn on'],
  ['Consent expiry date'],
  ['Opt-in expired on'],
  ['تاريخ سحب الموافقة'],
  ['تاريخ عدم الموافقة على الإعلانات'],
  ['تاريخ إلغاء الموافقة على الإعلانات'],
  ['تاريخ سحب الموافقة على الإعلانات'],
  ['تاريخ انتهاء الموافقة على الإعلانات'],
  ['Ads consent terminated on'],
  ['Ads consent deactivated on'],
  ['Ads consent disabled at'],
  ['Ads consent inactive since'],
  ['Ads consent suspended on'],
  ['Ads consent lost on'],
  ['Ads consent deleted on'],
  ['Ads consent void since'],
  ['تاريخ إيقاف الموافقة على الإعلانات'],
  ['تاريخ إزالة الموافقة على الإعلانات'],
  ['تاريخ حذف الموافقة على الإعلانات'],
])('never takes %s for the day when they agreed, and asks when somebody does', (header) => {
  expect(find([describe(3, header, ownColumn(header))])).toMatchObject({
    ...{ asked: [], dates: [], likelyDate: null },
  });
  expect(find([describe(3, header, dateField)])).toMatchObject({ asked: [3], dateAt: 3 });
});

test.each([
  ['Demo agreed on'],
  ['Agreed delivery date'],
  ['Agreed start date'],
  ['Date agreed to call'],
  ['Price agreed'],
  ['Agreed price'],
  ['Permission level'],
])('takes %s for an ordinary column', (header) => {
  const column = describe(3, header, ownColumn(header), ['1200', '2026-04-20']);
  const plain = describe(3, header, ownColumn(header), ['Admin']);

  expect(find([header === 'Permission level' ? plain : column])).toMatchObject({
    ...{ asked: [], about: [] },
  });
});

test('offers the columns that may say when they agreed, and prefers ads over emails', () => {
  const read = (...headers: string[]) => {
    const columns = headers.map((header, index) => describe(index, header, ownColumn(header)));
    const { dates, likelyDate } = find(columns);
    return [dates, likelyDate];
  };

  expect(read('Email opt-in date', 'Consent date')).toEqual([[0, 1], 1]);
  expect(read('Email opt-in date', 'Facebook opt-in date', 'Consent date')).toEqual([[0, 1, 2], 1]);
  expect(read('Consent date', 'Opt-in date')).toEqual([[0, 1], null]);
  expect(read('Email opt-in date', 'SMS opt-in date')).toEqual([[0, 1], null]);
  expect(read('Newsletter opt-in date')).toEqual([[0], 0]);
  expect(read('Consent withdrawn on', 'Consent date')).toEqual([[1], 1]);
  expect(read('Consent date, not for ads')).toEqual([[], null]);
});

test('offers a column without dates only when none has one', () => {
  const words = describe(0, 'Consent on', ownColumn('Consent on'), ['last spring']);

  expect(find([words])).toMatchObject({ dates: [0], likelyDate: 0 });
  expect(find([words, describe(1, 'Opt-in date', ownColumn('Opt-in date'))])).toMatchObject({
    ...{ dates: [1], likelyDate: 1 },
  });
  expect(find([describe(1, 'Signed', dateField, ['']), words])).toMatchObject({ dates: [1, 0] });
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
  for (const [how, found] of [
    ['Not accepted', 'Not'],
    ['Withdrawn', 'Withdrawn'],
    ['Opted out', 'opted out'],
    ['لم يوافق', 'لم'],
    ['Pop-up with 10% off', 'off'],
  ] as const) {
    expect(problems({ purpose: 'ads', order: 'day_first', how })).toEqual({
      how: `This reads like a no, because of "${found}". Say it in other words.`,
    });
  }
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

  expect(find(columns)).toEqual({
    ...{ asked: [], about: [1], dates: [], likelyDate: null },
    ...{ dateAt: null, answerAt: 1 },
  });
  expect(findAgreementProblems(columns, find(columns), open)).toEqual({});
});
