import { columnOutputs } from '@swift-wing/shared';
import type { ColumnOutput, EnrichmentOptions } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { idOf } from '../store/list-fixture.ts';
import {
  describeNameSource,
  describeOption,
  describeWithoutAnswer,
  findFilledColumn,
  guessInput,
  listGroups,
  listInputColumns,
} from './describe-options.ts';

const option = {
  output: 'work_email',
  isTaken: false,
  maximumMicros: 14_200,
  withoutAnswerMicros: 0,
  inputs: ['name', 'company'],
} as const satisfies EnrichmentOptions['options'][number];
const company = { id: idOf(2, 2), name: 'Company', field: 'company' } as const;
const domain = { id: idOf(2, 3), name: 'Website', field: 'company_domain' } as const;
const title = { id: idOf(2, 4), name: 'Role', field: 'job_title' } as const;

const website = {
  output: 'whatsapp',
  isTaken: false,
  maximumMicros: 0,
  withoutAnswerMicros: 0,
  inputs: ['domain'],
} as const satisfies EnrichmentOptions['options'][number];
const name = { id: idOf(2, 5), name: 'Contact', field: 'name' } as const;

function open(
  columns: EnrichmentOptions['columns'],
  ...options: readonly EnrichmentOptions['options'][number][]
): EnrichmentOptions {
  return { options: [...options], columns };
}

test('says what a column needs and the most it can cost', () => {
  const options = open([name, company, domain], option, website);
  expect(describeOption(options, option)).toEqual({
    value: 'work_email',
    name: 'Work email',
    note: 'Needs a name and a company',
    price: 'Up to 1.5 credits',
  });
  expect(describeOption(options, website)).toEqual({
    value: 'whatsapp',
    name: 'WhatsApp',
    note: 'Needs a website',
    price: 'Free',
  });
});

test('names the panel choices and prices of columns about the store', () => {
  const paid = { ...website, maximumMicros: 740, withoutAnswerMicros: 740 };
  const options = open([domain], paid);
  const describe = (output: ColumnOutput) => describeOption(options, { ...paid, output });

  expect(describe('google_rating').name).toBe('Google rating and reviews');
  expect(describe('meta_ads').name).toBe('Runs Meta ads now');
  expect(describe('industry').price).toBe('Up to 0.1 credits');
  expect(describe('company_size').price).toBe('0.1, or free with Industry');
  expect(describeWithoutAnswer(740)).toBe(
    'These sources charge without an answer too: up to 0.1 credits for one lead.',
  );
  expect(describeWithoutAnswer(0)).toBeNull();
});

test('a column that is there cannot be chosen again and has no price', () => {
  const taken = { ...option, isTaken: true };
  expect(describeOption(open([], taken), taken)).toEqual({
    value: 'work_email',
    name: 'Work email',
    note: 'Already in this list',
    price: null,
  });
});

test('says what is missing when the list has nothing to look a column up with', () => {
  const options = open([name, company], website);
  expect(describeOption(options, website)).toMatchObject({
    note: 'The list has no websites',
    price: null,
  });
  expect(describeOption(open([company], option), option).note).toBe('The list has no names');
  const notes = { id: idOf(2, 6), name: 'Notes', field: null };
  expect(describeOption(open([notes], website), website).price).toBe('Free');
});

test('groups the columns, and searches all of them whatever group is open', () => {
  const tiktok = { ...website, output: 'tiktok' } as const;
  const options = open([name, company, domain], website, option, tiktok);
  const show = (group: string, search: string) =>
    listGroups(options, { group, search }).map(({ choices, isNameHidden, name: title }) => ({
      title,
      isNameHidden,
      names: choices.map((choice) => choice.name),
    }));

  expect(show('all', '')).toEqual([
    { title: 'People', isNameHidden: false, names: ['Work email'] },
    { title: 'Store', isNameHidden: false, names: ['WhatsApp'] },
    { title: 'Social and Ads', isNameHidden: false, names: ['TikTok'] },
  ]);
  expect(show('store', '')).toEqual([{ title: 'Store', isNameHidden: true, names: ['WhatsApp'] }]);
  expect(show('store', ' TIK ')).toEqual([
    { title: 'Social and Ads', isNameHidden: false, names: ['TikTok'] },
  ]);
  expect(show('all', 'fax')).toEqual([]);
});

test('every column that can be found is in a group', () => {
  const all = columnOutputs.map((output) => ({ ...website, output }));
  const shown = listGroups(open([domain], ...all), { group: 'all', search: '' });
  expect(shown.flatMap(({ choices }) => choices.map(({ value }) => value)).toSorted()).toEqual(
    [...columnOutputs].toSorted(),
  );
});

test('takes the company from its name, because the website is always used as well', () => {
  expect(guessInput([domain, company], 'company')).toBe(company.id);
  expect(guessInput([domain], 'company')).toBe(domain.id);
  expect(guessInput([company], 'name')).toBeNull();
});

test('finds the imported column that gets the answers', () => {
  const options = { options: [], columns: [company, title] };

  expect(findFilledColumn(options, 'job_title')).toEqual(title);
  expect(findFilledColumn(options, 'work_email')).toBeUndefined();

  const uses = { id: idOf(2, 7), name: 'Uses', field: null };
  expect(findFilledColumn({ options: [], columns: [company, uses] }, 'tools')).toEqual(uses);
});

test('offers no column as the name of a person when it is known to hold something else', () => {
  const notes = { id: idOf(2, 6), name: 'Notes', field: null };
  const options = { options: [], columns: [company, domain, title, name, notes] };

  expect(listInputColumns(options, 'work_email', 'name')).toEqual([name, notes]);
  expect(listInputColumns(options, 'work_email', 'company')).toEqual([company, domain, notes]);
  expect(listInputColumns(options, 'company_domain', 'company')).toEqual([company, notes]);
  expect(listInputColumns(options, 'whatsapp', 'domain')).toEqual([domain, notes]);
});

test('says so when no column is known to hold the names of people', () => {
  const notes = { id: idOf(2, 6), name: 'Notes', field: null };

  expect(describeNameSource([notes])).toBe(
    'No column here is known to hold names. This needs the name of a person, not of a company.',
  );
  expect(describeNameSource([{ ...notes, field: 'name' }])).toBeUndefined();
});
