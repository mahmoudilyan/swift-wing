import type { Lead } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { describeAgreementEdit, describeDeletedDates, mergeValue } from './describe-agreement.ts';
import type { PageMessage } from './list-context.tsx';
import { makeColumn, makeLead } from './store/list-fixture.ts';

const name = makeColumn(1, { name: 'Name', field: 'name' });
const day = makeColumn(3, { name: 'Agreed to ads on', field: 'agreed_to_ads_on' });
const way = makeColumn(4, { name: 'How they agreed to ads', field: 'ads_agreement' });
const columns = [name, day, way];
const other: PageMessage = { tone: 'plain', title: '2 leads deleted' };
const fillIn = "Fill in 'How they agreed to ads' too. Without it the date does not count.";

function leadWith(on: string | null, how: string | null = null, index = 0) {
  return makeLead(index, {
    values: {
      1: `Lead ${index + 1}`,
      ...(on === null ? {} : { 3: on }),
      ...(how === null ? {} : { 4: how }),
    },
  });
}

type Edit = Parameters<typeof describeAgreementEdit>[0];

const after = (edit: Partial<Edit> & { lead: Lead }, message: PageMessage | null = null) =>
  describeAgreementEdit({ column: day, columns, isDateDeleted: false, ...edit })(message);
const remove = (index: number, message: PageMessage | null = null) =>
  after({ lead: leadWith(null, 'Form', index), isDateDeleted: true }, message);

test('a date without an answer asks for the answer, until it is there', () => {
  const asked = after({ lead: leadWith('2026-04-03') });

  expect(asked).toMatchObject({ tone: 'plain', title: fillIn });
  expect(after({ lead: leadWith('2026-04-03', 'Form'), column: way }, asked)).toBeNull();
  expect(after({ lead: leadWith('2026-04-03', '-'), column: way })?.title).toBe(fillIn);
  expect(after({ lead: leadWith('2026-04-03'), column: way })?.title).toBe(fillIn);
});

test('asks with the name that the column has in this list', () => {
  const renamed = [name, day, { ...way, name: 'Proof' }];

  expect(after({ lead: leadWith('2026-04-03'), columns: renamed })?.title).toBe(
    "Fill in 'Proof' too. Without it the date does not count.",
  );
  expect(after({ lead: leadWith('2026-04-03'), columns: [name, day] })?.title).toBe(
    'The date does not count, because this list has no column that says how they agreed. Importing a file with dates adds one.',
  );
});

test.each([
  ['Yes', 'Yes or no is not enough. Say how they agreed.'],
  ['No', 'Yes or no is not enough. Say how they agreed.'],
  ['لا', 'Yes or no is not enough. Say how they agreed.'],
  ['Not accepted', 'This reads like a no, because of "Not". Say it in other words.'],
])('the answer %j does not make a date count, and the page says why', (how, why) => {
  const title = `${why} Until then the date does not count.`;

  expect(after({ lead: leadWith('2026-04-03', how), column: way })?.title).toBe(title);
  expect(after({ lead: leadWith('2026-04-03', how) })?.title).toBe(title);
  expect(after({ lead: leadWith(null, how), column: way })).toBeNull();
});

test('a deleted date says that it is gone from this list only, and offers do not contact', () => {
  const lead = leadWith(null, 'Form');

  expect(after({ lead, isDateDeleted: true }, other)).toEqual({
    tone: 'plain',
    title:
      'The date is gone from this list only. Did this person withdraw? Put them on do not contact.',
    withoutDate: [lead],
  });
});

test('several deleted dates make one message with right words for many people', () => {
  const two = remove(1, remove(0));

  expect(two?.withoutDate?.map(({ number }) => number)).toEqual([1, 2]);
  expect(two?.title).toBe(
    'The dates are gone from this list only. Did these 2 people withdraw? Put them on do not contact.',
  );
  expect(remove(1, two)?.withoutDate).toHaveLength(2);

  const one = after({ lead: leadWith('2026-09-01', 'Form', 1) }, two);
  expect(one?.withoutDate?.map(({ number }) => number)).toEqual([1]);
  expect(after({ lead: leadWith('2026-09-01', 'Form') }, one)).toBeNull();
});

test('a date of somebody else, another cell or an empty one leaves the message alone', () => {
  const asked = after({ lead: leadWith('2026-04-03') });

  for (const message of [other, asked, remove(4)]) {
    expect(after({ lead: leadWith('2026-04-03', 'Form', 1) }, message)).toBe(message);
    expect(after({ lead: leadWith('2026-04-03'), column: name }, message)).toBe(message);
    expect(after({ lead: leadWith(null) }, message)).toBe(message);
  }
  expect(after({ lead: leadWith(null), isDateDeleted: false }, asked)).toBe(asked);
});

test.each([
  [0, null],
  [
    1,
    "The date is gone from this list only. Did this person withdraw? Put them on do not contact. Tick their row, then choose Don't contact.",
  ],
  [
    1204,
    "The dates are gone from this list only. Did some of these 1,204 people withdraw? Put them on do not contact. Tick their rows, then choose Don't contact.",
  ],
])('a deleted column says what happened to %j dates', (count, title) => {
  expect(describeDeletedDates(count)?.title ?? null).toBe(title);
});

test('puts one saved value into a lead, also an emptied one', () => {
  const lead = leadWith('2026-04-03', 'Form');

  expect(mergeValue(lead, day, leadWith('2026-09-01')).values).toEqual({
    ...{ 1: 'Lead 1', 3: '2026-09-01', 4: 'Form' },
  });
  expect(mergeValue(lead, day, leadWith(null)).values).toEqual({ 1: 'Lead 1', 4: 'Form' });
});
