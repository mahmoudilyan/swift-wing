import { countRefusals, guessColumns, readAgreementFacts, saysNo } from '@swift-wing/shared';
import type { ExistingColumn, ImportCheck } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import {
  chooseDate,
  chooseHow,
  chooseIgnored,
  chooseOrder,
  choosePurpose,
  chooseTarget,
  describeAgreement,
  describeEmailsOnly,
  describeListDates,
  describeNoes,
  describeOrder,
  describePurpose,
  describeRefusals,
} from './agreement-choices.ts';
import { startChoices } from './choose-columns.ts';
import type { ImportChoices } from './choose-columns.ts';

const how = 'Tick box in our plugin';
const signed: ExistingColumn = {
  id: '0193b4c0-0000-7000-8000-000000000001',
  name: 'Newsletter opt-in date',
  field: 'agreed_to_ads_on',
};

function open(
  file: Record<string, readonly string[]>,
  existingColumns: readonly ExistingColumn[] = [],
) {
  const all = { Name: ['Ada'], Company: ['Acme'], ...file };
  const headers = Object.keys(all);
  const [first = []] = Object.values(file);
  const rows = first.map((_, line) => Object.values(all).map((values) => values[line] ?? ''));
  const targets = guessColumns({ headers, rows, existingColumns });
  const check: ImportCheck = {
    rowCount: rows.length,
    columns: headers.map((header, index) => {
      const values = rows.map((row) => row[index] ?? '');
      const { holdsAnswers, holdsDates, unclearDate } = readAgreementFacts(values);
      return {
        ...{ index, header, example: '', target: targets[index] ?? null },
        ...{ holdsAnswers, holdsDates, unclearDate },
        noCount: values.filter(saysNo).length,
        refusalCount: countRefusals(header, values, new Date()),
      };
    }),
  };
  const source = { check, existingColumns };
  return {
    source,
    start: startChoices('leads.csv', check),
    read: (choices: ImportChoices) => describeAgreement(source, choices),
  };
}

test('a file without an agreement asks nothing and sends nothing about it', () => {
  const { read, start } = open({ Notes: ['Met in May'] });

  expect(read(start)).toEqual({
    ...{ asksPurpose: false, leftOut: [], unclearDate: null, asksHow: false },
    ...{ hasAnswers: false, problems: {}, part: undefined, waiting: [] },
    ...{ dateAt: null, dates: [], listDates: null, noes: null, refusals: [] },
  });
});

test('a consent date asks for the purpose first, and becomes the date for ads', () => {
  const { read, source, start } = open({ 'Consent date': ['03/04/2026'] });
  expect(start.keys).toEqual(['field-name', 'field-company', 'new']);
  expect(read(start)).toMatchObject({
    ...{ asksPurpose: true, unclearDate: null, asksHow: false, waiting: [2] },
    problems: { purpose: 'Choose what they agreed to.' },
  });

  const ads = choosePurpose(source, start, 'ads');

  expect(ads.keys).toEqual(['field-name', 'field-company', 'field-agreed_to_ads_on']);
  expect(read(ads)).toMatchObject({
    ...{ asksPurpose: true, unclearDate: '03/04/2026', asksHow: true, waiting: [] },
    problems: { order: 'Choose how to read this date.', how: 'Say how they agreed.' },
  });
  expect(read(chooseHow(chooseOrder(ads, 'day_first'), ` ${how} `))).toMatchObject({
    problems: {},
    part: { purpose: 'ads', order: 'day_first', how, ignored: [] },
  });
});

test('only emails leaves the columns about it out, until one of them is chosen again', () => {
  const { read, source, start } = open({
    'Consent date': ['2026-04-03'],
    'Consent source': ['Newsletter'],
  });

  const emails = choosePurpose(source, start, 'emails');

  expect(emails.keys).toEqual(start.keys);
  expect(read(emails)).toMatchObject({
    ...{ asksPurpose: true, leftOut: [2, 3], asksHow: false, problems: {} },
    part: { purpose: 'emails', order: null, how: null, ignored: [] },
  });
  expect(describeEmailsOnly(['Consent date', 'Consent source'])).toBe(
    'We leave out Consent date and Consent source, and store no agreement to ads.',
  );

  const again = chooseTarget(source, emails, { position: 2, key: 'new' });
  expect(read(again)).toMatchObject({
    leftOut: [],
    problems: { purpose: 'Choose what they agreed to.' },
  });
  const gone = chooseTarget(source, start, { position: 2, key: 'leave-out' });
  expect(read(gone)).toMatchObject({ asksPurpose: false, problems: {}, part: undefined });
});

test('the date that a list holds under another name gets the dates of the file', () => {
  const { read, source, start } = open({ 'newsletter opt-in date': ['2026-04-03'] }, [signed]);
  expect(read(start)).toMatchObject({ asksPurpose: true, waiting: [2] });

  expect(choosePurpose(source, start, 'ads').keys[2]).toBe('field-agreed_to_ads_on');
});

test('takes the column with dates, and leaves a column that goes there already', () => {
  const { source, start } = open({
    'Consent on': ['yes'],
    'Opt-in date': ['2026-04-03'],
    Signed: ['2026-04-03'],
  });
  expect(choosePurpose(source, start, 'ads').keys.slice(2)).toEqual([
    'new',
    'field-agreed_to_ads_on',
    'new',
  ]);

  const chosen = chooseTarget(source, start, { position: 4, key: 'field-agreed_to_ads_on' });
  expect(choosePurpose(source, chosen, 'ads').keys.slice(2)).toEqual([
    'new',
    'new',
    'field-agreed_to_ads_on',
  ]);
});

test('another column asks again what people agreed to and how to read its dates', () => {
  const { source, start } = open({ 'Consent date': ['03/04/2026'], Signed: ['05/06/2026'] });
  const answered = chooseOrder(choosePurpose(source, start, 'ads'), 'day_first');
  const same = chooseTarget(source, answered, { position: 0, key: 'field-job_title' });
  expect(same).toMatchObject({ purpose: 'ads', order: 'day_first' });

  const without = chooseTarget(source, answered, { position: 2, key: 'leave-out' });
  const other = chooseTarget(source, without, { position: 3, key: 'field-agreed_to_ads_on' });

  expect(other).toMatchObject({ purpose: null, order: null });
});

test('a column that says ads asks only how, unless the file has the answers', () => {
  const dated = open({ 'Agreed to ads on': ['2026-04-03'] });
  expect(dated.read(dated.start)).toMatchObject({
    ...{ asksPurpose: false, asksHow: true, hasAnswers: false },
    problems: { how: 'Say how they agreed.' },
  });

  const answered = open({ 'Agreed to ads on': ['2026-04-03'], 'How they agreed to ads': [how] });
  expect(answered.read(answered.start)).toMatchObject({
    ...{ asksPurpose: false, asksHow: true, hasAnswers: true, problems: {} },
    part: { purpose: 'ads', order: null, how: null, ignored: [] },
  });
});

test('shows both ways to read a date', () => {
  expect(describeOrder('03/04/2026')).toEqual({
    label: 'How should we read 03/04/2026?',
    options: [
      { value: 'day_first', name: '3 April' },
      { value: 'month_first', name: '4 March' },
    ],
  });
});

test('takes the column about ads, names it, and lets somebody choose another one', () => {
  const { read, source, start } = open({
    'Email opt-in date': ['2026-01-03', '2026-01-04'],
    'Facebook opt-in date': ['', '2026-02-04'],
    'Consent withdrawn on': ['2026-05-04', ''],
  });
  expect(read(start).dates).toEqual([]);

  const ads = choosePurpose(source, start, 'ads');

  expect(ads.keys.slice(2)).toEqual(['new', 'field-agreed_to_ads_on', 'new']);
  expect(read(ads)).toMatchObject({
    ...{ dates: [2, 3], dateAt: 3 },
    refusals: [
      { index: 2, rowCount: 0, isIgnored: false },
      { index: 4, rowCount: 1, isIgnored: false },
    ],
  });

  const other = chooseDate(source, chooseOrder(ads, 'day_first'), 2);
  expect(other.keys.slice(2)).toEqual(['field-agreed_to_ads_on', 'new', 'new']);
  expect(other.order).toBeNull();
  expect(read(other)).toMatchObject({ dates: [2, 3], dateAt: 2 });
});

test('never takes the day of a withdrawal', () => {
  const { read, source, start } = open({
    'Consent withdrawn on': ['2026-09-01', ''],
    'Consent date': ['', '2026-04-03'],
  });

  const ads = choosePurpose(source, start, 'ads');

  expect(ads.keys.slice(2)).toEqual(['new', 'field-agreed_to_ads_on']);
  expect(read(ads)).toMatchObject({
    ...{ dates: [], dateAt: 3 },
    refusals: [{ index: 2, rowCount: 1, isIgnored: false }],
  });
});

test('asks for the column when two are as good, and takes none of them for an answer', () => {
  const { read, source, start } = open({
    'Consent date': ['2026-04-03'],
    'Opt-in date': ['2026-04-04'],
  });

  const ads = choosePurpose(source, start, 'ads');

  expect(ads.keys.slice(2)).toEqual(['new', 'new']);
  expect(read(ads)).toMatchObject({
    ...{ dates: [2, 3], dateAt: null, asksHow: false },
    problems: { date: 'Choose a column.' },
  });
  expect(read(chooseDate(source, ads, 3))).toMatchObject({
    ...{ dateAt: 3, asksHow: true, problems: { how: 'Say how they agreed.' } },
  });
  const none = chooseDate(source, chooseDate(source, ads, 3), null);
  expect(none.keys.slice(2)).toEqual(['new', 'new']);
  expect(read(none)).toMatchObject({ dateAt: null, problems: {}, part: { purpose: 'ads' } });
  expect(read(choosePurpose(source, none, 'ads')).problems).toEqual({ date: 'Choose a column.' });
});

test('a date that goes back to an ordinary column is no agreement, and the page knows it', () => {
  const { read, source, start } = open({
    'Consent date': ['2026-04-03'],
    'Opt-in date': ['2026-04-04'],
  });
  const chosen = chooseDate(source, choosePurpose(source, start, 'ads'), 2);

  const back = chooseTarget(source, chosen, { position: 2, key: 'new' });

  expect(back).toMatchObject({ purpose: 'ads', withoutDate: true });
  expect(read(back)).toMatchObject({ dateAt: null, problems: {}, asksHow: false });
});

test('says under the answer what it does with the columns', () => {
  const words = (view: Partial<Parameters<typeof describePurpose>[0]>) =>
    describePurpose(
      { dateAt: null, leftOut: [], problems: {}, ...view },
      { purpose: 'ads', nameAt: (index) => ['Name', 'Consent date'][index] ?? '' },
    );

  expect(words({ dateAt: 1 })).toBe('We use Consent date as the day when they agreed.');
  expect(words({})).toBe(
    'We use no column as the day when they agreed, so we store no agreement to ads.',
  );
  expect(words({ problems: { date: 'Choose a column.' } })).toBe('');
  expect(words({ leftOut: [1] })).toBe('We leave out Consent date, and store no agreement to ads.');
});

test('says how many rows a column can take a date from, and how many answers read like a no', () => {
  const rows = (rowCount: number) => describeRefusals({ name: 'Opted out of SMS', rowCount });

  expect([rows(0), rows(1), rows(1204)]).toEqual([
    'Opted out of SMS: 0 rows',
    'Opted out of SMS: up to 1 row',
    'Opted out of SMS: up to 1,204 rows',
  ]);
  expect(describeNoes({ name: 'How', rowCount: 1 })).toBe(
    '1 answer in How reads like a no. This row gets no date.',
  );
  expect(describeNoes({ name: 'How', rowCount: 1204 })).toBe(
    '1,204 answers in How read like a no. These rows get no date.',
  );
});

const withSms = {
  'Ads consent date': ['2026-04-03', '2026-04-03'],
  'How they agreed to ads': ['No', 'Form'],
  'Ads consent': ['Yes', 'No'],
  'SMS opt-in': ['', 'Pending'],
  'Consent source': ['Web', 'Fair'],
};

test('lists every column about consent or with a clear no before the import, also one that is left out', () => {
  const { read, source, start } = open({
    ...withSms,
    Status: ['Subscribed', 'Unsubscribed'],
    Stage: ['Won', 'Lost'],
  });
  const without = chooseTarget(source, start, { position: 4, key: 'leave-out' });
  const view = {
    noes: { index: 3, rowCount: 1 },
    refusals: [
      { index: 4, rowCount: 1, isIgnored: false },
      { index: 5, rowCount: 1, isIgnored: false },
      { index: 7, rowCount: 1, isIgnored: false },
    ],
  };

  expect(read(start)).toMatchObject(view);
  expect(read(without)).toMatchObject(view);
});

test('sends the columns that somebody unticked, until they tick them again', () => {
  const { read, source, start } = open(withSms);
  const unticked = chooseIgnored(start, { index: 5, isIgnored: true });

  expect(read(unticked)).toMatchObject({
    refusals: [{ isIgnored: false }, { index: 5, isIgnored: true }],
    part: { ignored: [5] },
  });
  const renamed = chooseTarget(source, unticked, { position: 4, key: 'leave-out' });
  expect(read(renamed).part?.ignored).toEqual([5]);
  expect(chooseIgnored(unticked, { index: 5, isIgnored: false }).ignored).toEqual([]);
});

test('another date, answer column or purpose ticks every column again', () => {
  const { read, source, start } = open({
    'Consent date': ['2026-04-03'],
    'Opt-in date': ['2026-04-04'],
    'SMS opt-in': ['Pending'],
  });
  const ads = chooseDate(source, choosePurpose(source, start, 'ads'), 2);
  const unticked = chooseIgnored(ads, { index: 4, isIgnored: true });
  expect(read(unticked).part?.ignored).toEqual([4]);

  for (const changed of [
    chooseDate(source, unticked, 3),
    chooseDate(source, unticked, null),
    choosePurpose(source, unticked, 'emails'),
    chooseTarget(source, unticked, { position: 2, key: 'leave-out' }),
    chooseTarget(source, unticked, { position: 4, key: 'field-ads_agreement' }),
  ]) {
    expect(changed.ignored).toEqual([]);
  }
  const same = chooseTarget(source, unticked, { position: 0, key: 'field-job_title' });
  expect(read(same).part?.ignored).toEqual([4]);
});

test('a list with dates can lose some of them, which the page says before the import', () => {
  const file = { 'Agreed to ads on': ['2026-04-03'] };
  const fresh = open(file);
  const known = open(file, [signed]);

  expect(fresh.read(fresh.start).listDates).toBeNull();
  expect(known.read(known.start).listDates).toBe('too');
  expect(describeListDates('too')).toBe(
    'People who are already in this list lose their date too, when their row clearly says no or that they withdrew. A row that is older than their date changes nothing.',
  );
  expect(describeListDates('only')).toBe(
    'We take no date from this file. People who are already in this list lose their date when their row clearly says no or that they withdrew. A row that is older than their date changes nothing.',
  );
});

test('a file without dates shows what can take the dates of the list away', () => {
  const file = { Status: ['Subscribed', 'Unsubscribed'], Notes: ['', 'Met in May'] };
  const fresh = open(file);
  expect(fresh.read(fresh.start)).toMatchObject({ listDates: null, refusals: [], part: undefined });

  const { read, start } = open(file, [signed]);
  expect(read(start)).toMatchObject({
    ...{ asksPurpose: false, asksHow: false, dateAt: null, listDates: 'only', problems: {} },
    refusals: [{ index: 2, rowCount: 1, isIgnored: false }],
    part: { purpose: 'ads', order: null, how: null, ignored: [] },
  });
  expect(read(chooseIgnored(start, { index: 2, isIgnored: true })).part?.ignored).toEqual([2]);

  const plain = open({ Notes: ['Met in May'] }, [signed]);
  expect(plain.read(plain.start)).toMatchObject({ listDates: null, part: undefined });
});

test('a consent date for emails, or one that is not chosen yet, takes nothing away', () => {
  const { read, source, start } = open(
    {
      'Consent date': ['2026-04-03'],
      'Opt-in date': ['2026-04-04'],
      Status: ['Unsubscribed'],
    },
    [signed],
  );
  const ads = choosePurpose(source, start, 'ads');
  const nothing = { listDates: null, refusals: [] };

  expect(read(start)).toMatchObject(nothing);
  expect(read(choosePurpose(source, start, 'emails'))).toMatchObject(nothing);
  expect(read(ads)).toMatchObject(nothing);
  expect(read(chooseDate(source, ads, 2)).listDates).toBe('too');
  expect(read(chooseDate(source, ads, null))).toMatchObject({
    listDates: 'only',
    refusals: [{ index: 2 }, { index: 3 }, { index: 4, rowCount: 1 }],
  });
});
