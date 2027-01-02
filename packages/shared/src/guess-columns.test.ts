import { expect, test } from 'vitest';
import { findMappingProblems } from './find-mapping-problems.ts';
import { guessColumns } from './guess-columns.ts';

const columnId = '0193b4c0-0000-7000-8000-000000000001';

function guess(headers: string[], rows: string[][] = [], existingColumns = [] as const) {
  return guessColumns({ headers, rows, existingColumns });
}

test('guesses the file of the design', () => {
  expect(
    guess(
      ['full_name', 'company', 'website', 'title', 'partner', 'notes'],
      [['Judith Whitlock', 'Alder & Rowe', 'alderrowe.com', 'CFO', 'North', 'Met in May']],
    ),
  ).toEqual([
    { kind: 'field', field: 'name' },
    { kind: 'field', field: 'company' },
    { kind: 'field', field: 'company_domain' },
    { kind: 'field', field: 'job_title' },
    { kind: 'new', name: 'Partner' },
    { kind: 'new', name: 'Notes' },
  ]);
});

test('guesses a field once, for the leftmost column', () => {
  expect(guess(['E-Mail', 'Email address'])).toEqual([
    { kind: 'field', field: 'work_email' },
    { kind: 'new', name: 'Email address' },
  ]);
});

test('joins first and last name', () => {
  expect(guess(['First Name', 'Surname'])).toEqual([
    { kind: 'name_part', part: 'first' },
    { kind: 'name_part', part: 'last' },
  ]);
});

test('prefers a full name to its parts', () => {
  expect(guess(['First name', 'Last name', 'Name'])).toEqual([
    { kind: 'new', name: 'First name' },
    { kind: 'new', name: 'Last name' },
    { kind: 'field', field: 'name' },
  ]);
});

test('takes an enriched store column for a column of its own', () => {
  const whatsapp = { id: 'whatsapp', name: 'WhatsApp', field: 'whatsapp' } as const;
  expect(guessColumns({ headers: ['whatsapp'], rows: [], existingColumns: [whatsapp] })).toEqual([
    { kind: 'column', columnId: 'whatsapp' },
  ]);
});

test('finds the columns of an existing list by name', () => {
  expect(
    guessColumns({
      headers: ['PARTNER', 'Mail', 'Other'],
      rows: [],
      existingColumns: [
        { id: columnId, name: 'Partner', field: null },
        { id: columnId, name: 'Mail', field: 'work_email' },
      ],
    }),
  ).toEqual([
    { kind: 'column', columnId },
    { kind: 'field', field: 'work_email' },
    { kind: 'new', name: 'Other' },
  ]);
});

test('reads LinkedIn addresses, emails and domains from the values', () => {
  const row = (name: string) => [`linkedin.com/in/${name}`, `${name}@acme.com`, `${name}.com`];

  expect(guess(['a', 'b', 'c'], ['ada', 'bob', 'cleo'].map(row))).toEqual([
    { kind: 'field', field: 'linkedin_url' },
    { kind: 'field', field: 'work_email' },
    { kind: 'field', field: 'company_domain' },
  ]);
});

test('never takes a second email or a company page for a website', () => {
  const rows = ['ada', 'bob', 'cleo'].map((name) => [
    `${name}@acme.com`,
    `${name}@home.com`,
    `linkedin.com/company/${name}`,
  ]);

  expect(guess(['Email', 'Private', 'Page'], rows)).toEqual([
    { kind: 'field', field: 'work_email' },
    { kind: 'new', name: 'Private' },
    { kind: 'new', name: 'Page' },
  ]);
});

test('needs 3 values, and 4 of 5 that fit', () => {
  const column = (...values: string[]) =>
    guess(
      ['x'],
      values.map((value) => [value]),
    )[0];
  const domain = { kind: 'field', field: 'company_domain' };

  expect(column('a.com', 'b.com', 'n/a')).toEqual({ kind: 'new', name: 'X' });
  expect(column('a.com', 'b.com', 'c.com', 'd.com', 'none of them')).toEqual(domain);
  expect(column('a.com', 'b.com', 'c.com', 'nothing', 'none of them')).not.toEqual(domain);
});

test('prefers a header over the values of an earlier column', () => {
  const rows = ['ada', 'bob', 'cleo'].map((name) => [`${name}@home.com`, `${name}@acme.com`]);

  expect(guess(['Reach', 'Email'], rows)[1]).toEqual({ kind: 'field', field: 'work_email' });
});

test('leaves out empty columns and the reasons of an earlier import', () => {
  expect(guess(['', 'Why it was left out', ' '], [['', 'No name', 'x']])).toEqual([
    null,
    null,
    { kind: 'new', name: 'Column 3' },
  ]);
});

test('makes a readable name that fits', () => {
  expect(guess(['lead_source'])).toEqual([{ kind: 'new', name: 'Lead source' }]);
  expect(guess(['x'.repeat(300)])).toEqual([{ kind: 'new', name: `X${'x'.repeat(199)}` }]);
});

test('suggests the agreement only for columns whose name says ads', () => {
  expect(guess(['Agreed to ads on', 'How they agreed to ads'])).toEqual([
    { kind: 'field', field: 'agreed_to_ads_on' },
    { kind: 'field', field: 'ads_agreement' },
  ]);
  expect(guess(['ads_consent_date'])).toEqual([{ kind: 'field', field: 'agreed_to_ads_on' }]);
  expect(guess(['Consent date', 'Opt-in date', 'Agreed on', 'Date'], [['2026-04-03']])).toEqual([
    { kind: 'new', name: 'Consent date' },
    { kind: 'new', name: 'Opt-in date' },
    { kind: 'new', name: 'Agreed on' },
    { kind: 'new', name: 'Date' },
  ]);
});

test('leaves the consent date of a list a column of its own', () => {
  const existingColumns = [{ id: columnId, name: 'Consent date', field: null }];

  expect(guessColumns({ headers: ['Consent date'], rows: [], existingColumns })).toEqual([
    { kind: 'column', columnId },
  ]);
});

test('never takes a yes or no about ads for the way they agreed', () => {
  expect(guess(['Ads consent date', 'Ads agreement'], [['2026-04-03', 'No']])).toEqual([
    { kind: 'field', field: 'agreed_to_ads_on' },
    { kind: 'new', name: 'Ads agreement' },
  ]);
});

test('suggests the agreement for no other name that the list gave its column', () => {
  const existingColumns = [
    { id: columnId, name: 'Newsletter opt-in date', field: 'agreed_to_ads_on' },
    { id: columnId, name: 'Source', field: 'ads_agreement' },
  ] as const;

  expect(
    guessColumns({
      headers: ['Newsletter opt-in date', 'Source', 'How they agreed to ads'],
      rows: [],
      existingColumns,
    }),
  ).toEqual([
    { kind: 'new', name: 'Newsletter opt-in date' },
    { kind: 'new', name: 'Source' },
    { kind: 'field', field: 'ads_agreement' },
  ]);
});

test('guesses nothing from the values of a column that holds the agreement in the list', () => {
  const existingColumns = [
    { id: columnId, name: 'Agreement source', field: 'ads_agreement' },
  ] as const;
  const headers = ['Name', 'Company', 'agreement-source', 'Agreement source'];
  const rows = ['ada', 'bob', 'cleo'].map((name) => [
    name,
    'Acme',
    `https://${name}.example/terms`,
    `https://${name}.example/terms`,
  ]);
  const targets = guessColumns({ headers, rows, existingColumns });

  expect(targets).toEqual([
    { kind: 'field', field: 'name' },
    { kind: 'field', field: 'company' },
    { kind: 'new', name: 'Agreement source' },
    { kind: 'new', name: 'Agreement source' },
  ]);
  expect(
    findMappingProblems({
      columns: targets.flatMap((target, index) => (target === null ? [] : [{ index, target }])),
      existingColumns,
    }),
  ).toEqual([
    { index: 2, message: 'Agreement source is used twice.' },
    { index: 3, message: 'Agreement source is used twice.' },
  ]);
});

test('suggests the agreement for a column that mentions ads and holds dates', () => {
  const column = (header: string, ...values: string[]) =>
    guess(
      [header],
      values.map((value) => [value]),
    )[0];
  const agreement = { kind: 'field', field: 'agreed_to_ads_on' };
  const days = ['2026-04-03', '03/04/2026', '3 April 2026'];

  expect(column('OK with ads since', ...days)).toEqual(agreement);
  expect(column('Advertising permission', ...days, '5 May 2026', 'later')).toEqual(agreement);
  expect(column('الإعلانات', ...days)).toEqual(agreement);
  expect(column('OK with ads since', ...days.slice(1))).toMatchObject({ kind: 'new' });
  expect(column('OK with ads since', ...days, 'yes')).toMatchObject({ kind: 'new' });
  expect(column('No ads since', ...days)).toMatchObject({ kind: 'new' });
  expect(column('OK with ads since', ...Array.from({ length: 60 }, () => ''), ...days)).toEqual(
    agreement,
  );
  expect(column('Created at', ...days)).toMatchObject({ kind: 'new' });
  expect(column('Runs Meta ads', 'Yes', 'No', 'Yes')).toMatchObject({ kind: 'new' });
  expect(column('Ad group', 'Brand', 'Shoes', 'Sale')).toMatchObject({ kind: 'new' });
  expect(column('Ad spend', '1200', '900', '15')).toMatchObject({ kind: 'new' });
});

test.each([
  ...['Ads consent withdrawn on', 'Ads consent revoked date', 'Ads consent expired on'],
  ...['Ads opt-in cancelled on', 'Consent to ads declined on', 'Declined ads on'],
  ...['Ads unsubscribe date', "Didn't agree to ads (date)", 'Agreement to ads ended on'],
  ...['تاريخ سحب الموافقة على الإعلانات', 'تاريخ عدم الموافقة على الإعلانات'],
  ...['تاريخ رفض الإعلانات', 'Agreed to ads (newsletter only) on'],
  ...['Email advertising consent date', 'Consent to advertising emails (date)'],
  ...['SMS advertising consent date', 'Newsletter & advertising opt-in time'],
  ...['تاريخ الموافقة على الرسائل الإعلانية', 'تاريخ الموافقة على استقبال الإعلانات عبر البريد'],
  ...['Ads consent terminated on', 'Ads consent deactivated on', 'Ads consent disabled at'],
  ...['Ads consent inactive since', 'Ads consent suspended on', 'Ads consent lost on'],
  ...['Ads consent deleted on', 'Ads consent void since', 'تاريخ إيقاف الموافقة على الإعلانات'],
  ...['تاريخ إزالة الموافقة على الإعلانات', 'تاريخ حذف الموافقة على الإعلانات'],
])('does not suggest the agreement for %s', (header) => {
  const days = [['2026-04-03'], ['2026-04-04'], ['2026-04-05']];

  expect(guess([header], days)).toMatchObject([{ kind: 'new' }]);
});
