import type { Lead } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import {
  describeAgreementEdit,
  describeAgreementNotes,
  describeDeletedDates,
  forgetLeads,
  keepNotes,
  mergeValue,
  refreshNotes,
} from './describe-agreement.ts';
import type { PageMessage } from './list-context.tsx';
import { makeColumn, makeLead } from './store/list-fixture.ts';

const name = makeColumn(1, { name: 'Name', field: 'name' });
const day = makeColumn(3, { name: 'Agreed to ads on', field: 'agreed_to_ads_on' });
const way = makeColumn(4, { name: 'How they agreed to ads', field: 'ads_agreement' });
const columns = [name, day, way];
const other: PageMessage = { tone: 'plain', title: '2 leads deleted' };
const none = { agreement: { gone: [], uncounted: [] } };
const fillIn = "Fill in 'How they agreed to ads' too. Without it the date does not count.";
const fillInTwo =
  "2 dates do not count yet. Fill in 'How they agreed to ads' for these people too.";
const oneIsGone =
  'The date is gone from this list only. Did this person withdraw? Put them on do not contact.';
const twoAreGone =
  'The dates are gone from this list only. Did these 2 people withdraw? Put them on do not contact.';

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
const describe = (
  message: PageMessage | null,
  { rows = [], shown = columns }: { rows?: readonly Lead[]; shown?: typeof columns } = {},
) => {
  const notes = describeAgreementNotes(message?.agreement, {
    columns: shown,
    findLead: (id) => rows.find((lead) => lead.id === id),
  });
  return notes === null ? null : [notes.title, notes.text, notes.gone.map(({ number }) => number)];
};

test('a date without an answer asks for the answer, until it is there', () => {
  const asked = after({ lead: leadWith('2026-04-03') });

  expect(describe(asked)).toEqual([fillIn, undefined, []]);
  expect(after({ lead: leadWith('2026-04-03', 'Form'), column: way }, asked)).toBeNull();
  for (const how of ['-', null]) {
    expect(describe(after({ lead: leadWith('2026-04-03', how), column: way }))?.[0]).toBe(fillIn);
  }
});

test('asks with the name that the column has in this list', () => {
  const asked = after({ lead: leadWith('2026-04-03') });

  expect(describe(asked, { shown: [name, day, { ...way, name: 'Proof' }] })?.[0]).toBe(
    "Fill in 'Proof' too. Without it the date does not count.",
  );
  expect(describe(asked, { shown: [name, day] })?.[0]).toBe(
    'The date does not count, because this list has no column that says how they agreed. Importing a file with dates adds one.',
  );
  expect(describe(asked, { shown: [name, way] })).toBeNull();
});

test.each([
  ['Yes', 'Yes or no is not enough. Say how they agreed.'],
  ['No', 'Yes or no is not enough. Say how they agreed.'],
  ['لا', 'Yes or no is not enough. Say how they agreed.'],
  ['Not accepted', 'This reads like a no, because of "Not". Say it in other words.'],
])('the answer %j does not make a date count, and the page says why', (how, why) => {
  const title = `${why} Until then the date does not count.`;

  expect(describe(after({ lead: leadWith('2026-04-03', how), column: way }))?.[0]).toBe(title);
  expect(describe(after({ lead: leadWith('2026-04-03', how) }))?.[0]).toBe(title);
  expect(after({ lead: leadWith(null, how), column: way })).toBeNull();
});

test('the words about a date that does not count stay until the last one counts', () => {
  const dated = [0, 1, 2].map((index) => leadWith('2026-04-03', null, index));
  const three = dated.reduce<PageMessage | null>((message, lead) => after({ lead }, message), null);
  expect(describe(three)?.[0]).toBe(
    "3 dates do not count yet. Fill in 'How they agreed to ads' for these people too.",
  );

  const two = after({ lead: leadWith('2026-04-03', 'Form', 2), column: way }, three);
  expect(describe(two)?.[0]).toBe(fillInTwo);
  const mixed = after({ lead: leadWith('2026-04-03', 'Yes', 1), column: way }, two);
  expect(describe(mixed)?.[0]).toBe(
    "2 dates do not count yet. Say in 'How they agreed to ads' how each of these people agreed.",
  );
  expect(describe(two, { shown: [name, day] })?.[0]).toBe(
    'These 2 dates do not count, because this list has no column that says how they agreed. Importing a file with dates adds one.',
  );

  const one = after({ lead: leadWith('2026-04-03', 'Form', 1), column: way }, mixed);
  expect(describe(one)?.[0]).toBe(fillIn);
  expect(after({ lead: leadWith('2026-04-03', 'Form'), column: way }, one)).toBeNull();
});

test('a deleted date says that it is gone from this list only, and offers do not contact', () => {
  expect(describe(remove(0, other))).toEqual([oneIsGone, undefined, [1]]);
  expect(remove(0, other)?.title).toBeUndefined();
});

test('several deleted dates make one message with right words for many people', () => {
  const two = remove(1, remove(0));

  expect(describe(two)).toEqual([twoAreGone, undefined, [1, 2]]);
  expect(describe(remove(1, two))?.[2]).toHaveLength(2);

  const one = after({ lead: leadWith('2026-09-01', 'Form', 1) }, two);
  expect(describe(one)?.[2]).toEqual([1]);
  expect(after({ lead: leadWith('2026-09-01', 'Form') }, one)).toBeNull();
});

test('a date that does not count leaves an open offer alone', () => {
  const offer = after({ lead: leadWith('2026-04-03', 'Form', 1) }, remove(2, remove(1, remove(0))));
  const both = after({ lead: leadWith('2026-04-03', null, 5) }, offer);

  expect(describe(both)).toEqual([twoAreGone, fillIn, [1, 3]]);
  const filled = after({ lead: leadWith('2026-04-03', 'Form', 5), column: way }, both);
  expect(describe(filled)).toEqual([twoAreGone, undefined, [1, 3]]);
  expect(describe(remove(3, filled))?.[2]).toEqual([1, 3, 4]);
});

test('a lead that got its date back in another way leaves the message', () => {
  const message = after({ lead: leadWith('2026-04-03', null, 2) }, remove(1, remove(0)));
  const back = leadWith('2026-06-01', 'Form');
  const counted = leadWith('2026-04-03', 'Form', 2);

  expect(describe(message, { rows: [back] })).toEqual([oneIsGone, fillIn, [2]]);
  expect(describe(message, { rows: [back, counted] })).toEqual([oneIsGone, undefined, [2]]);
  const all = [back, counted, leadWith('2026-06-01', 'Form', 1)];
  expect(describe(message, { rows: all })).toBeNull();
  const fresh = message?.agreement && refreshNotes(message.agreement, { leads: all, goneIds: [] });
  expect(describeAgreementNotes(fresh, { columns, findLead: () => undefined })).toBeNull();
});

test('a lead the server no longer has leaves, and one it could not read stays', () => {
  const message = after({ lead: leadWith('2026-04-03', null, 2) }, remove(1, remove(0)));
  const { agreement = none.agreement } = message ?? {};
  const [first] = agreement.gone;
  const goneIds = [first?.id ?? '', leadWith(null, null, 2).id];

  const left = refreshNotes(agreement, { leads: [], goneIds });

  expect(describe({ ...other, agreement: left })).toEqual([oneIsGone, undefined, [2]]);
});

test('leads that are blocked or deleted leave, and the others stay', () => {
  const message = after({ lead: leadWith('2026-04-03', null, 2) }, remove(1, remove(0)));
  const gone = message?.agreement?.gone.map(({ id }) => id) ?? [];

  const left = forgetLeads(message?.agreement, gone);

  expect(describe({ ...other, ...left })).toEqual([fillIn, undefined, []]);
  expect(forgetLeads(left.agreement, [leadWith(null, null, 2).id])).toEqual(none);
  expect(forgetLeads(undefined, gone)).toEqual(none);
});

test('another message leaves the open questions, until it answers them or all is dismissed', () => {
  const open = after({ lead: leadWith('2026-04-03', null, 2) }, remove(1, remove(0)));
  const both = keepNotes(open, other);

  expect(both).toMatchObject({ title: '2 leads deleted' });
  expect(describe(both)).toEqual([twoAreGone, fillIn, [1, 2]]);
  expect(describe(keepNotes(both, describeDeletedDates(3)))).toEqual([twoAreGone, fillIn, [1, 2]]);
  expect(keepNotes(null, other)).toEqual(other);
  expect(keepNotes(both, both)).toBe(both);

  const gone = open?.agreement?.gone.map(({ id }) => id) ?? [];
  const answered = keepNotes(both, { ...other, ...forgetLeads(both?.agreement, gone) });
  expect(describe(answered)).toEqual([fillIn, undefined, []]);
  expect(describe(keepNotes(remove(0), { ...other, ...none }))).toBeNull();
  expect(keepNotes(both, null)).toBeNull();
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
