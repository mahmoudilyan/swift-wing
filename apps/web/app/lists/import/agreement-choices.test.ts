import { guessColumns, readAgreementFacts } from '@swift-wing/shared';
import type { ExistingColumn, ImportCheck } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import {
  chooseHow,
  chooseOrder,
  choosePurpose,
  chooseTarget,
  describeAgreement,
  describeEmailsOnly,
  describeOrder,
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
      const facts = readAgreementFacts(rows.map((row) => row[index] ?? ''));
      const { holdsAnswers, holdsDates, unclearDate } = facts;
      return {
        ...{ index, header, example: '', target: targets[index] ?? null },
        ...{ holdsAnswers, holdsDates, unclearDate },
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
    part: { purpose: 'ads', order: 'day_first', how },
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
    part: { purpose: 'emails', order: null, how: null },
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
    part: { purpose: 'ads', order: null, how: null },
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
