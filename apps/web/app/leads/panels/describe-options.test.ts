import type { EnrichmentOptions } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { idOf } from '../store/list-fixture.ts';
import {
  describeNameSource,
  describeOption,
  findFilledColumn,
  guessInput,
  listInputColumns,
} from './describe-options.ts';

const option = {
  output: 'work_email',
  isTaken: false,
  maximumMicros: 14_200,
  inputs: ['name', 'company'],
} as const satisfies EnrichmentOptions['options'][number];
const company = { id: idOf(2, 2), name: 'Company', field: 'company' } as const;
const domain = { id: idOf(2, 3), name: 'Website', field: 'company_domain' } as const;
const title = { id: idOf(2, 4), name: 'Role', field: 'job_title' } as const;

test('says what a lookup needs and the most it can cost', () => {
  expect(describeOption({ ...option, inputs: [...option.inputs] })).toEqual({
    value: 'work_email',
    name: 'Work email',
    note: 'Needs a name and a company',
    end: 'Up to 15 credits',
  });
  expect(
    describeOption({
      output: 'company_domain',
      isTaken: false,
      maximumMicros: 0,
      inputs: ['company'],
    }),
  ).toEqual({
    value: 'company_domain',
    name: 'Company domain',
    note: 'Needs a company',
    end: 'Free',
  });
});

test('an output that is there cannot be chosen again and has no price', () => {
  expect(describeOption({ ...option, inputs: [...option.inputs], isTaken: true })).toEqual({
    value: 'work_email',
    name: 'Work email',
    note: 'Already in this list',
    disabled: true,
  });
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
});

test('offers no column as the name of a person when it is known to hold something else', () => {
  const name = { id: idOf(2, 5), name: 'Contact', field: 'name' } as const;
  const notes = { id: idOf(2, 6), name: 'Notes', field: null };
  const options = { options: [], columns: [company, domain, title, name, notes] };

  expect(listInputColumns(options, 'work_email', 'name')).toEqual([name, notes]);
  expect(listInputColumns(options, 'work_email', 'company')).toEqual([company, domain, notes]);
  expect(listInputColumns(options, 'company_domain', 'company')).toEqual([company, notes]);
});

test('says so when no column is known to hold the names of people', () => {
  const notes = { id: idOf(2, 6), name: 'Notes', field: null };

  expect(describeNameSource([notes])).toBe(
    'No column here is known to hold names. This needs the name of a person, not of a company.',
  );
  expect(describeNameSource([{ ...notes, field: 'name' }])).toBeUndefined();
});
