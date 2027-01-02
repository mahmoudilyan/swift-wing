import { eq, sql } from 'drizzle-orm';
import { expect, test } from 'vitest';
import { z } from 'zod';
import {
  deleteColumn,
  editCell,
  indexLeadChanges,
  listLiveColumns,
  purgeLists,
  saveAttemptOutcome,
  saveCellResult,
  settleLookup,
} from '../src/index.ts';
import {
  findFoundContacts,
  forgetFoundContact,
  markFoundContacts,
} from '../src/queries/found-contacts.ts';
import { hashContact } from '../src/queries/contact-hash.ts';
import type { Contact } from '../src/queries/contact-hash.ts';
import type { FoundContact } from '../src/queries/found-contacts.ts';
import { foundContacts, leads, sheetRows, sheets } from '../src/schema/index.ts';
import { describeCompany, saveCompanies, startCompanyBuild } from './company-build.ts';
import {
  createEnrichedList,
  createWorkspace,
  finishRow,
  firstEndpointId,
  openRun,
  reserveFirst,
  rowAt,
} from './enriched-list.ts';
import { importTestFile, toField, toRows } from './import-file.ts';
import { createLeadList } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';
import { describePeople, savePage, startTestBuild } from './people-build.ts';
import { indexAll, readIndexOrigins, readOrigins } from './read-by-field.ts';

const database = await openTestDatabase();
const hashesSchema = z.array(z.object({ hash: z.string() }));
const fileFields = ['name', 'work_email', 'phone', 'country', 'agreed_to_ads_on'] as const;
type FilePerson = Partial<Record<(typeof fileFields)[number], string>>;

const mark = (workspaceId: string, ...contacts: FoundContact[]) =>
  database.transaction((transaction) => markFoundContacts(transaction, workspaceId, contacts));

async function isFound(workspaceId: string, contact: Contact) {
  const [known] = await findFoundContacts(database, workspaceId, [contact]);
  return known !== undefined;
}

async function importPeople(workspaceId: string, people: readonly FilePerson[]) {
  const { listId } = await importTestFile(database, {
    workspaceId,
    targets: fileFields.map(toField),
    rows: toRows(people.map((person) => fileFields.map((field) => person[field] ?? ''))),
  });
  return listId;
}

async function readImported(workspaceId: string, people: readonly FilePerson[]) {
  return readOrigins(database, await importPeople(workspaceId, people));
}

async function purgeEverything(workspaceId: string) {
  await database
    .update(sheets)
    .set({ deletedAt: new Date('2020-01-01') })
    .where(eq(sheets.workspaceId, workspaceId));
  await purgeLists(database, { before: new Date('2021-01-01') });
  expect(await database.$count(sheets, eq(sheets.workspaceId, workspaceId))).toBe(0);
}

test.each([
  ['name', 'Ada Lane'],
  ['name', 'محمد  العلي'],
  ['name', 'أحمد\u00a0الزهراني'],
  ['name', 'JOSÉ ÁLVAREZ'],
  ['name', 'Jose\u0301 A\u0301lvarez'],
  ['name', 'İLKER ŞAHİN'],
  ['name', 'ΟΔΥΣΣΕΥΣ'],
  ['name', '\u200fمحمد\u200b العلي\u202c\u2066\u061c\u00ad'],
  ['name', 'Straße\u2007\u202f\ufeff\u3000\u0085\u2028 7'],
  ['email', ' Ada@Acme.COM '],
  ['email', '\u00a0ada@acme.com\ufeff'],
  ['email', 'A.da.Lane+shop@GMail.com'],
  ['email', 'a.da+x@googlemail.com'],
  ['email', '+x@gmail.com'],
  ['email', '+x@googlemail.com'],
  ['email', 'a.da+x@notgmail.com'],
  ['email', 'JOSÉ@acme.com'],
  ['phone', '+966500000101'],
  ['phone', '+966 (50) 000-0101'],
  ['phone', '00966500000101'],
  ['phone', '966500000101'],
  ['phone', '٠٥٠٠٠٠٠١٠١'],
  ['phone', '+۹۶۶ ۵۰ ۰۰۰ ۰۱۰۱'],
  ['phone', '\u200e+966 50 000 0101\u200f'],
] as const)('Postgres and the program make the same hash of a %s', async (kind, value) => {
  const workspaceId = await createWorkspace(database);
  const hash = hashContact(workspaceId, kind, value);

  const { rows } = await database.execute(
    sql`select hash_found_contact(${workspaceId}::uuid, ${kind}, ${value}) as hash`,
  );

  expect(hash).toMatch(/^[\da-f]{64}$/);
  expect(hashesSchema.parse(rows)).toEqual([{ hash }]);
  expect(hashContact(await createWorkspace(database), kind, value)).not.toBe(hash);
});

test.each<[Contact['kind'], string, string]>([
  ['email', 'ada@acme.com', ' ADA@Acme.com\u00a0'],
  ['email', 'a.da@gmail.com', 'ada@gmail.com'],
  ['email', 'ada@gmail.com', 'A.D.A+shop@gmail.com'],
  ['email', 'a.da@gmail.com', 'ada@googlemail.com'],
  ['name', 'José Álvarez', 'jose\u0301  a\u0301lvarez'],
  ['name', 'محمد العلي', 'محمد\u00a0العلي'],
  ['name', 'محمد العلي', '\u200fمحمد العلي'],
  ['name', 'Sara Ali', 'Sara\u200b Ali'],
  ['email', 'ada@acme.com', '\u200eada@acme.com'],
  ['phone', '+966500000101', '00966500000101'],
  ['phone', '00966500000101', '+966 50 000 0101'],
  ['phone', '966500000101', '+966500000101'],
])('knows a found %s in another spelling', async (kind, found, given) => {
  const workspaceId = await createWorkspace(database);
  await mark(workspaceId, { kind, value: found, source: 'finder' });

  expect(await isFound(workspaceId, { kind, value: given })).toBe(true);
  expect(await isFound(await createWorkspace(database), { kind, value: given })).toBe(false);
  expect(JSON.stringify(await database.select().from(foundContacts))).not.toContain(found);
});

test('reads a phone with the home country of the lead', async () => {
  const workspaceId = await createWorkspace(database);
  const phone = { kind: 'phone', value: '050 000 0101' } as const;
  await mark(workspaceId, { ...phone, country: 'Saudi Arabia', source: 'finder' });

  expect(await isFound(workspaceId, { kind: 'phone', value: '+966500000101' })).toBe(true);
  expect(await isFound(workspaceId, { ...phone, country: 'SA' })).toBe(true);
  expect(await isFound(workspaceId, { ...phone, country: 'Germany' })).toBe(false);
});

test('a phone that could not be read when it was found is known once it can be read', async () => {
  const workspaceId = await createWorkspace(database);
  const phone = { kind: 'phone', value: '0500000101' } as const;
  await mark(workspaceId, { ...phone, source: 'finder' });

  expect(await isFound(workspaceId, phone)).toBe(true);
  expect(await isFound(workspaceId, { ...phone, country: 'Saudi Arabia' })).toBe(true);
});

test('an email is no name and no phone, and a blank text is nothing', async () => {
  const workspaceId = await createWorkspace(database);
  const source = 'finder';
  await mark(
    workspaceId,
    { kind: 'email', value: 'ada@acme.com', source },
    { kind: 'phone', value: 'n/a', source },
    { kind: 'name', value: ' - ', source },
    { kind: 'email', value: '', source },
  );

  expect(await isFound(workspaceId, { kind: 'name', value: 'ada@acme.com' })).toBe(false);
  expect(await isFound(workspaceId, { kind: 'name', value: '-' })).toBe(false);
  expect(await database.$count(foundContacts, eq(foundContacts.workspaceId, workspaceId))).toBe(1);
});

test('keeps the first source, and forgets an email in every spelling', async () => {
  const workspaceId = await createWorkspace(database);
  const email = { kind: 'email', value: 'a.da@gmail.com' } as const;
  await mark(workspaceId, { ...email, source: 'first' });
  await mark(workspaceId, { ...email, source: 'second' });
  const read = async () => (await findFoundContacts(database, workspaceId, [email]))[0]?.source;
  expect(await read()).toBe('first');

  const stranger = await createWorkspace(database);
  const forget = (id: string) =>
    database.transaction((transaction) => forgetFoundContact(transaction, id, ['ADA@gmail.com']));
  await forget(stranger);
  expect(await read()).toBe('first');
  await forget(workspaceId);
  expect(await read()).toBeUndefined();
});

test('a file brings back the source of what was found here, also with a date', async () => {
  const workspaceId = await createWorkspace(database);
  await mark(
    workspaceId,
    { kind: 'email', value: 'ada@acme.com', source: 'finder' },
    { kind: 'phone', value: '+966500000101', source: 'dialer' },
    { kind: 'name', value: 'Ada Lane', source: 'people_search' },
  );
  const people = [
    { name: 'ADA lane', work_email: 'Ada@Acme.com', phone: '00966500000101' },
    { name: 'Bob', phone: '050 000 0101', country: 'Saudi Arabia', agreed_to_ads_on: '2026-04-03' },
    { name: 'Cleo', work_email: 'cleo@acme.com', phone: '+4930123456', country: 'Germany' },
  ];

  expect(await readImported(workspaceId, people)).toEqual([
    { name: 'people_search', work_email: 'finder', phone: 'dialer' },
    { phone: 'dialer' },
    {},
  ]);
  expect(await readImported(await createWorkspace(database), people)).toEqual([{}, {}, {}]);
});

test('a detail typed by hand that was found here counts as found, and a country does not', async () => {
  const workspaceId = await createWorkspace(database);
  await mark(
    workspaceId,
    { kind: 'email', value: 'a.da@gmail.com', source: 'finder' },
    { kind: 'phone', value: '+966500000101', source: 'dialer' },
    { kind: 'name', value: 'Ada Lane', source: 'people_search' },
  );
  const sheetId = await importPeople(workspaceId, [{ name: 'Bob', country: 'SA' }]);
  const columns = await listLiveColumns(database, sheetId);
  const [row] = await database.select().from(sheetRows).where(eq(sheetRows.sheetId, sheetId));
  const edit = (field: (typeof fileFields)[number], value: string | null) =>
    editCell(database, {
      ...{ workspaceId, rowId: row?.id ?? '', value },
      columnId: columns.find((column) => column.field === field)?.id ?? '',
    });

  await edit('name', 'ada lane');
  await edit('work_email', 'ada@gmail.com');
  await edit('phone', '050 000 0101');
  await edit('country', 'Saudi Arabia');
  const found = { name: 'people_search', work_email: 'finder', phone: 'dialer' };
  expect(await readOrigins(database, sheetId)).toEqual([found]);

  await edit('phone', '00966 50 000 0101');
  expect(await readOrigins(database, sheetId)).toEqual([found]);

  await edit('name', 'Ada');
  await edit('work_email', 'ada.lane@acme.com');
  await edit('phone', null);
  expect(await readOrigins(database, sheetId)).toEqual([{}]);
});

test('what the customer had first stays their own, and what comes later counts as found', async () => {
  const workspaceId = await createWorkspace(database);
  const own = { name: 'Ada Lane', work_email: 'ada@example.com', phone: '+966500000101' };
  const ownId = await importPeople(workspaceId, [own]);
  await indexAll(database);

  const list = await createEnrichedList(database, { workspaceId, leads: [['Bob', 'Acme']] });
  const run = await list.startRun();
  await openRun(database, run);
  await finishRow(database, { ...run, rowId: rowAt(list, 0) }, 'found');
  const stores = await startCompanyBuild(database, { workspaceId });
  await saveCompanies(database, stores.buildId, [describeCompany(1)]);
  await indexAll(database);

  expect(await readOrigins(database, ownId)).toEqual([{}]);
  expect(await readIndexOrigins(database, ownId)).toEqual([{}]);
  const [row] = await database.select().from(sheetRows).where(eq(sheetRows.sheetId, ownId));
  const columns = await listLiveColumns(database, ownId);
  for (const [field, value] of [
    ['work_email', 'ADA@example.com'],
    ['phone', '00966500000101'],
  ]) {
    const columnId = columns.find((column) => column.field === field)?.id ?? '';
    await editCell(database, { workspaceId, rowId: row?.id ?? '', columnId, value: value ?? '' });
  }
  expect(await readOrigins(database, ownId)).toEqual([{}]);
  expect(await readImported(workspaceId, [own])).toEqual([
    { work_email: firstEndpointId, phone: 'store_website' },
  ]);
});

test('an answer that was not written, because somebody had typed, is remembered', async () => {
  const list = await createEnrichedList(database, { leads: [['Ada', 'Acme']] });
  const { columnId, reference, workspaceId } = list;
  const rowId = rowAt(list, 0);
  const run = await list.startRun();
  await openRun(database, run);
  await editCell(database, { ...reference, rowId, columnId, value: 'typed@acme.com' });

  expect(await finishRow(database, { ...run, rowId }, 'found')).toBe('kept_edit');

  expect(await readOrigins(database, list.sheetId)).toEqual([{}]);
  expect(await readImported(workspaceId, [{ work_email: 'ada@example.com' }])).toEqual([
    { work_email: firstEndpointId },
  ]);
});

test('an answer for a column that was deleted meanwhile is remembered', async () => {
  const list = await createEnrichedList(database, { leads: [['Ada', 'Acme']] });
  const run = await list.startRun();
  await openRun(database, run);
  const cell = { ...run, rowId: rowAt(list, 0) };
  const value = 'ada@example.com';
  const lookupId = await reserveFirst(database, cell);
  await deleteColumn(database, { ...list.reference, columnId: list.columnId });

  await settleLookup(database, {
    ...{ ...cell, lookupId },
    answer: { status: 'found', costMicros: 0, value },
  });
  const result = { status: 'found', value, endpointId: firstEndpointId } as const;
  expect(await saveCellResult(database, { ...cell, result })).toBe('not_held');

  expect(await readImported(list.workspaceId, [{ work_email: 'ada@example.com' }])).toEqual([
    { work_email: firstEndpointId },
  ]);
});

test('an accepted answer for a lead that was deleted meanwhile is remembered', async () => {
  const list = await createEnrichedList(database, { leads: [['Ada', 'Acme']] });
  const run = await list.startRun();
  await openRun(database, run);
  const cell = { ...run, rowId: rowAt(list, 0) };
  const lookupId = await reserveFirst(database, cell);
  await settleLookup(database, {
    ...{ ...cell, lookupId },
    answer: { status: 'found', costMicros: 0, value: 'ada@example.com' },
  });
  await saveAttemptOutcome(database, { ...cell, pass: 1, position: 1, outcome: 'accepted' });
  await saveCellResult(database, { ...cell, result: { status: 'skipped' } });

  expect(await readImported(list.workspaceId, [{ work_email: 'ada@example.com' }])).toEqual([
    { work_email: firstEndpointId },
  ]);
});

test('a phone that a lookup found is read with the country of its lead', async () => {
  const workspaceId = await createWorkspace(database);
  const list = await createEnrichedList(database, {
    workspaceId,
    output: 'phone_number',
    leads: [['Ada', 'Acme']],
  });
  const rowId = rowAt(list, 0);
  await importTestFile(database, {
    workspaceId,
    destination: { listId: list.sheetId },
    targets: [toField('name'), toField('company'), toField('country')],
    rows: toRows([['Zoe', 'Zest', 'Saudi Arabia']]),
  });
  const country = (await listLiveColumns(database, list.sheetId)).find(
    ({ field }) => field === 'country',
  );
  await editCell(database, {
    ...{ ...list.reference, rowId, columnId: country?.id ?? '' },
    value: 'Saudi Arabia',
  });
  const run = await list.startRun();
  await openRun(database, run);
  await finishRow(database, { ...run, rowId }, 'found', '0500000101');

  expect(await readImported(workspaceId, [{ phone: '+966500000101' }])).toEqual([
    { phone: firstEndpointId },
  ]);
});

test('remembers the contacts of a store search and the names of a people search, without lists', async () => {
  const workspaceId = await createWorkspace(database);
  const stores = await startCompanyBuild(database, { workspaceId });
  await saveCompanies(database, stores.buildId, [describeCompany(1)], { isLast: true });
  const people = await startTestBuild(database, { workspaceId });
  await savePage(database, people.buildId, describePeople(1, 1), {
    country: 'Germany',
    isLast: true,
  });
  await purgeEverything(workspaceId);

  expect(
    await readImported(workspaceId, [
      { name: 'PERSON 1', work_email: 'Sales@shop-1.example', phone: '966500000101' },
      { name: 'Ada', phone: '+966500000102', country: 'Germany' },
    ]),
  ).toEqual([
    { name: 'people_search', work_email: 'store_website', phone: 'store_website' },
    { phone: 'store_website' },
  ]);
});

test('the index does not remember a checked email again that the person confirmed', async () => {
  const list = await createEnrichedList(database, { leads: [['Ada', 'Acme']] });
  const { workspaceId } = list;
  const run = await list.startRun();
  await openRun(database, run);
  await finishRow(database, { ...run, rowId: rowAt(list, 0) }, 'found');

  await database.transaction((transaction) =>
    forgetFoundContact(transaction, workspaceId, ['ada@example.com']),
  );
  expect(await readOrigins(database, list.sheetId)).toEqual([{}]);
  await indexAll(database);

  expect(await readImported(workspaceId, [{ work_email: 'ada@example.com' }])).toEqual([{}]);
});

test('an email check remembers its email again when nothing else does', async () => {
  const list = await createEnrichedList(database, { leads: [['Ada', 'Acme']] });
  const { workspaceId } = list;
  const run = await list.startRun();
  await openRun(database, run);
  await finishRow(database, { ...run, rowId: rowAt(list, 0) }, 'found');
  await database.delete(foundContacts).where(eq(foundContacts.workspaceId, workspaceId));

  await indexAll(database);

  expect(await readImported(workspaceId, [{ work_email: 'ada@example.com' }])).toEqual([
    { work_email: firstEndpointId },
  ]);
});

test('a phone without a country counts as found once its country is typed', async () => {
  const workspaceId = await createWorkspace(database);
  const phone = '0500000101';
  const early = await importPeople(workspaceId, [{ name: 'Early', phone }]);
  await mark(workspaceId, { kind: 'phone', value: '+966500000101', source: 'dialer' });
  const late = await importPeople(workspaceId, [{ name: 'Late', phone }]);
  await indexAll(database);
  expect(await readOrigins(database, late)).toEqual([{}]);

  for (const sheetId of [early, late]) {
    const [row] = await database.select().from(sheetRows).where(eq(sheetRows.sheetId, sheetId));
    const columns = await listLiveColumns(database, sheetId);
    await editCell(database, {
      ...{ workspaceId, rowId: row?.id ?? '', value: 'Saudi Arabia' },
      columnId: columns.find(({ field }) => field === 'country')?.id ?? '',
    });
  }
  await indexAll(database);

  expect(await readOrigins(database, late)).toEqual([{ phone: 'dialer' }]);
  expect(await readIndexOrigins(database, late)).toEqual([{ phone: 'dialer' }]);
  expect(await readOrigins(database, early)).toEqual([{}]);
});

test('old phones in any spelling reach every lead that has them', async () => {
  const workspaceId = await createWorkspace(database);
  const fields = ['name', 'phone', 'country'] as const;
  const own = await createLeadList(database, {
    workspaceId,
    fields,
    leads: [
      { name: 'Ada', phone: '+966500000101' },
      { name: 'Bob', phone: '0500000102', country: 'Saudi Arabia' },
      { name: 'Cleo', phone: '+966500000103' },
    ],
  });
  await indexAll(database);
  const old = await createLeadList(database, {
    workspaceId,
    fields,
    leads: [{ name: 'Old', phone: '0500000101', country: 'Saudi Arabia' }],
  });
  await database
    .update(sheetRows)
    .set({ origins: { 2: 'dialer' } })
    .where(eq(sheetRows.sheetId, old.sheetId));
  const before = { kind: 'phone', foundAt: null } as const;
  await mark(
    workspaceId,
    { ...before, value: '+966500000102', source: 'store_catalog' },
    { ...before, value: '0500000101', source: 'dialer' },
  );
  await own.edit(1, { name: 'Bob', phone: '050 000 0102', country: 'Saudi Arabia' });

  let rounds = 0;
  while ((await indexLeadChanges(database)).hasMore) {
    rounds += 1;
    expect(rounds).toBeLessThan(10);
  }

  const expected = [{ phone: 'dialer' }, { phone: 'store_catalog' }, {}];
  expect(await readOrigins(database, own.sheetId)).toEqual(expected);
  expect(await readIndexOrigins(database, own.sheetId)).toEqual(expected);
  expect(await database.$count(leads, eq(leads.workspaceId, workspaceId))).toBe(4);
});
