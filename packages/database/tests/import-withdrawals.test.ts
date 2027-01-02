import { and, asc, eq, isNull } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  findImportResult,
  importLeads,
  indexLeadChanges,
  requestChangedLists,
} from '../src/index.ts';
import type { ImportRejection, ImportRow, ImportTarget } from '../src/index.ts';
import { audienceTargets, leads, sheetRows, sheetStats } from '../src/schema/index.ts';
import { createLinkedAudience } from './audience-fixture.ts';
import { describeImport, importTestFile, toField, toRows } from './import-file.ts';
import { createLeadList, createWorkspace, listRowsByField } from './lead-list.ts';
import type { TestLead } from './lead-list.ts';
import { waitForLockWaits } from './lock-waits.ts';
import { openTestDatabase } from './open-test-database.ts';

const database = await openTestDatabase();
const minute = 60_000;
const fields = ['name', 'company', 'agreed_to_ads_on', 'ads_agreement'] as const;
const targets = fields.map(toField);
const how = 'Tick box in our plugin, https://shop.example/terms';
const ada = { name: 'Ada', company: 'Acme' };
const bob = { name: 'Bob', company: 'Birch' };
const agreed = (day: string, answer = how) => ({ agreed_to_ads_on: day, ads_agreement: answer });
const already = 'Already in this list';
const taken = 'Said no or withdrew, date taken away';
const kept = 'No clear yes in the file, still has a date';
const today = new Date().toISOString().slice(0, 10);

type Line = { cells: readonly string[] } & Pick<ImportRow, 'dateProblem' | 'withdrawal'>;

const saysNo = (on: string | null, person: TestLead = ada): Line => ({
  cells: [person.name ?? '', person.company ?? '', '', ''],
  dateProblem: 'refused',
  withdrawal: { on },
});
const agrees = (on: string, person: TestLead = ada): Line => ({
  cells: [person.name ?? '', person.company ?? '', on, how],
});
const unclear: Line = { cells: ['Ada', 'Acme', '', ''], dateProblem: 'refused' };

async function openList(people: readonly TestLead[]) {
  const workspaceId = await createWorkspace(database);
  return createLeadList(database, { workspaceId, fields, leads: people });
}

type List = { workspaceId: string; sheetId: string };

async function importLines(
  { workspaceId, sheetId }: List,
  lines: readonly Line[],
  into: readonly ImportTarget[] = targets,
  rejections: readonly ImportRejection[] = [],
) {
  const { importId } = await importTestFile(database, {
    rejections,
    ...{ workspaceId, targets: into, destination: { listId: sheetId } },
    rows: toRows(lines.map(({ cells }) => cells.slice(0, into.length))).map((row, index) => ({
      ...row,
      dateProblem: lines[index]?.dateProblem,
      withdrawal: lines[index]?.withdrawal,
    })),
  });
  return findImportResult(database, { workspaceId, importId, shownRejections: 100 });
}

function readMarks({ sheetId }: List) {
  return database
    .select({ on: sheetRows.deletedAgreementOn })
    .from(sheetRows)
    .where(and(eq(sheetRows.sheetId, sheetId), isNull(sheetRows.deletedAt)))
    .orderBy(asc(sheetRows.position));
}

async function indexAll() {
  while ((await indexLeadChanges(database)).hasMore) {
    await Promise.resolve();
  }
}

test('a clear no takes the date and the answer away, and the same file cannot bring them back', async () => {
  const list = await openList([
    { ...ada, ...agreed('2026-04-03') },
    { ...bob, ...agreed('2026-05-01') },
    { name: 'Cleo', company: 'Cedar' },
  ]);

  const result = await importLines(list, [
    saysNo(null),
    saysNo('2026-09-01', bob),
    saysNo(null, { name: 'Cleo', company: 'Cedar' }),
    saysNo(null, { name: 'Dan', company: 'Dune' }),
  ]);

  expect(result).toMatchObject({
    ...{ importedCount: 1, updatedCount: 0, rejectedCount: 3 },
    ...{ takenDateCount: 2, keptDateCount: 0, refusedCount: 2 },
    rejections: [
      { lineNumber: 2, reason: taken },
      { lineNumber: 3, reason: taken },
      { lineNumber: 4, reason: already },
    ],
  });
  expect((await listRowsByField(database, list.sheetId)).slice(0, 2)).toEqual([ada, bob]);
  expect(await readMarks(list)).toEqual([
    ...[{ on: today }, { on: '2026-09-01' }, { on: today }, { on: today }],
  ]);

  const old = [agrees('2026-04-03'), agrees('2026-05-01', bob)];
  expect(await importLines(list, old)).toMatchObject({ updatedCount: 0, takenDateCount: 0 });
  await database
    .update(sheetRows)
    .set({ deletedAt: new Date() })
    .where(eq(sheetRows.sheetId, list.sheetId));
  expect(await importLines(list, old)).toMatchObject({ importedCount: 2, datedCount: 0 });
  expect(await listRowsByField(database, list.sheetId)).toEqual([ada, bob]);
  expect(await importLines(list, [agrees('2026-09-02', bob)])).toMatchObject({ updatedCount: 1 });
});

test.each<[string, string | null, boolean]>([
  ['from before the date', '2026-04-02', false],
  ['from the day of the date', '2026-04-03', true],
  ['from a later day', '2026-04-04', true],
  ['without a day', null, true],
])('a no %s', async (_, on, isTaken) => {
  const list = await openList([{ ...ada, ...agreed('2026-04-03') }]);

  const result = await importLines(list, [saysNo(on)]);

  expect(result).toMatchObject({
    ...{ takenDateCount: isTaken ? 1 : 0, keptDateCount: isTaken ? 0 : 1, refusedCount: 0 },
    rejections: [{ reason: isTaken ? taken : kept }],
  });
  expect(await listRowsByField(database, list.sheetId)).toEqual([
    isTaken ? ada : { ...ada, ...agreed('2026-04-03') },
  ]);
  expect(await readMarks(list)).toEqual([{ on: isTaken ? (on ?? today) : null }]);
});

test.each<[string, readonly Line[], TestLead, string | null]>([
  ['a later agreement', [saysNo('2026-05-01'), agrees('2026-06-01')], agreed('2026-06-01'), null],
  ['an agreement of that day', [agrees('2026-05-01'), saysNo('2026-05-01')], {}, '2026-05-01'],
  ['an earlier agreement', [agrees('2026-04-30'), saysNo('2026-05-01')], {}, '2026-05-01'],
  ['an agreement, and the no has no day', [agrees('2026-06-01'), saysNo(null)], {}, today],
  [
    'an agreement between two noes',
    [saysNo('2026-05-01'), agrees('2026-06-01'), saysNo('2026-07-01')],
    ...([{}, '2026-07-01'] as const),
  ],
  [
    'a later agreement, and a value that is not clear',
    [saysNo('2026-05-01'), agrees('2026-06-01'), unclear],
    ...([{}, '2026-05-01'] as const),
  ],
  ['a value that is not clear', [unclear, saysNo(null)], {}, today],
])('a clear no next to %s', async (_, lines, after, mark) => {
  const list = await openList([{ ...ada, ...agreed('2026-04-03') }]);

  await importLines(list, lines);

  expect(await listRowsByField(database, list.sheetId)).toEqual([{ ...ada, ...after }]);
  expect(await readMarks(list)).toEqual([{ on: mark }]);
});

test('a new person who agreed again after a no gets the later date', async () => {
  const list = await openList([]);

  const result = await importLines(list, [
    ...[saysNo('2026-05-01'), agrees('2026-06-01')],
    ...[agrees('2026-05-01', bob), saysNo('2026-06-01', bob)],
  ]);

  expect(result).toMatchObject({ importedCount: 2, datedCount: 1, refusedCount: 1 });
  expect(await listRowsByField(database, list.sheetId)).toEqual([
    { ...ada, ...agreed('2026-06-01') },
    bob,
  ]);
});

test('a value that is not clear keeps the date, and so does a day that cannot be read', async () => {
  const list = await openList([
    { ...ada, ...agreed('2026-04-03') },
    { ...bob, ...agreed('yes') },
  ]);

  const result = await importLines(list, [unclear, saysNo(null, bob)]);

  expect(result).toMatchObject({ takenDateCount: 0, keptDateCount: 1, refusedCount: 1 });
  expect(await listRowsByField(database, list.sheetId)).toEqual([
    { ...ada, ...agreed('2026-04-03') },
    { ...bob, ...agreed('yes') },
  ]);
});

test('the latest day that was taken away stays, and a date without an answer goes too', async () => {
  const list = await openList([
    { ...ada, agreed_to_ads_on: '3 April 2026' },
    { ...bob, ...agreed('2026-04-03') },
  ]);
  const [, bobRow = ''] = list.rowIds;
  await database
    .update(sheetRows)
    .set({ deletedAgreementOn: '2026-08-01' })
    .where(eq(sheetRows.id, bobRow));

  await importLines(list, [saysNo('2026-04-03'), saysNo('2026-05-01', bob)]);

  expect(await listRowsByField(database, list.sheetId)).toEqual([ada, bob]);
  expect(await readMarks(list)).toEqual([{ on: '2026-04-03' }, { on: '2026-08-01' }]);
});

test('a file without a date takes dates away as well, and counts nobody as refused', async () => {
  const list = await openList([{ ...ada, ...agreed('2026-04-03') }, bob]);
  const people = targets.slice(0, 2);
  const left = (person: TestLead): Line => ({ ...saysNo(null, person), dateProblem: undefined });

  const result = await importLines(
    list,
    [left(ada), left(bob), left({ name: 'Cleo', company: 'Cedar' })],
    people,
  );

  expect(result).toMatchObject({
    ...{ importedCount: 1, takenDateCount: 1, refusedCount: 0, keptDateCount: 0 },
    rejections: [{ reason: taken }, { reason: already }],
  });
  expect((await listRowsByField(database, list.sheetId))[0]).toEqual(ada);
});

test('an older file cannot bring back an agreement from before a withdrawal', async () => {
  const list = await openList([{ ...ada, ...agreed('2026-04-03') }, bob]);
  const cleo = { name: 'Cleo', company: 'Cedar' };
  await importLines(
    list,
    [ada, bob, cleo].map((person) => saysNo('2026-09-01', person)),
  );

  const old = [agrees('2026-07-01'), agrees('2026-04-03', bob), agrees('2026-09-01', cleo)];
  expect(await importLines(list, old)).toMatchObject({ updatedCount: 0, takenDateCount: 0 });
  expect(await listRowsByField(database, list.sheetId)).toEqual([ada, bob, cleo]);

  const later = [ada, bob, cleo].map((person) => agrees('2026-09-02', person));
  expect(await importLines(list, later)).toMatchObject({ updatedCount: 3 });
});

test('an agreement that is older than a mark does not save the date before a withdrawal', async () => {
  const list = await openList([{ ...ada, ...agreed('2026-04-03') }]);
  await database
    .update(sheetRows)
    .set({ deletedAgreementOn: '2026-08-01' })
    .where(eq(sheetRows.sheetId, list.sheetId));

  const result = await importLines(list, [saysNo('2026-05-01'), agrees('2026-06-01')]);

  expect(result).toMatchObject({ takenDateCount: 1, updatedCount: 0 });
  expect(await listRowsByField(database, list.sheetId)).toEqual([ada]);
});

const detailed = ['name', 'company', 'work_email', 'linkedin_url', 'agreed_to_ads_on'] as const;
const withDetails = [...detailed, 'ads_agreement'] as const;
type Details = Partial<Record<(typeof withDetails)[number], string>>;

async function importDetails(
  people: readonly Details[],
  rows: readonly (Details & { on?: string | null })[],
  left: readonly (Details & { on: string | null; reason: string })[] = [],
) {
  const workspaceId = await createWorkspace(database);
  const list = await createLeadList(database, {
    ...{ workspaceId, fields: withDetails, leads: people },
  });
  const toLine = ({ on, ...lead }: Details & { on?: string | null }): Line => ({
    cells: withDetails.map((field) => lead[field] ?? ''),
    ...(on === undefined ? {} : { dateProblem: 'refused' as const, withdrawal: { on } }),
  });
  const rejections = left.map(({ reason, ...lead }, index) => {
    const row = { ...toLine(lead), lineNumber: 100 + index, summary: '', original: [] };
    return { ...{ lineNumber: row.lineNumber, summary: '', original: [] }, reason, row };
  });
  const result = await importLines(list, rows.map(toLine), withDetails.map(toField), rejections);
  const after = await listRowsByField(database, list.sheetId);
  return { result, days: after.map(({ agreed_to_ads_on: day }) => day ?? null) };
}

const email = 'ada@acme.example';
const linkedin = 'linkedin.com/in/ada-l';
const old = agreed('2026-04-03');
const twoOfOne: Details[] = [
  { ...ada, work_email: email, ...old },
  { ...{ name: 'Ada L', company: 'Acme Ltd' }, work_email: email, ...old },
];

test.each<[string, Details[], Details]>([
  ['the same email', twoOfOne, { ...ada, work_email: email }],
  [
    'only the address on LinkedIn, and only the email',
    [
      { name: 'A.', company: 'X', linkedin_url: linkedin, ...old },
      { name: 'B.', company: 'Y', work_email: email, ...old },
    ],
    { ...ada, work_email: email, linkedin_url: linkedin },
  ],
  [
    'the same name and company, and the row has nothing else',
    [
      { ...bob, work_email: 'bob@birch.example', ...old },
      { ...bob, work_email: 'b2@birch.example', ...old },
    ],
    bob,
  ],
  [
    'the email, and the other one only the name',
    [
      { ...ada, work_email: email, ...old },
      { ...ada, ...old },
    ],
    { ...ada, work_email: email },
  ],
])('a no reaches both leads of one person: %s', async (_, people, row) => {
  const { days, result } = await importDetails(people, [{ ...row, on: '2026-09-01' }]);

  expect(days).toEqual([null, null]);
  expect(result).toMatchObject({
    ...{ takenDateCount: 1, keptDateCount: 0, importedCount: 0 },
    rejections: [{ reason: taken }],
  });
});

const tied = { ...ada, work_email: email, linkedin_url: linkedin, ...old };

test.each<[string, Details[]]>([
  ['the email', [tied, { name: 'A. L', company: 'Acme Ltd', work_email: email, ...old }]],
  [
    'the email, over several leads',
    [
      { name: 'A. L', company: 'Acme Ltd', work_email: email, ...old },
      { name: 'B.', company: 'X', linkedin_url: 'linkedin.com/in/other', ...old },
      { ...tied, linkedin_url: 'linkedin.com/in/other' },
      { name: 'C.', company: 'Y', work_email: email, linkedin_url: linkedin, ...old },
    ],
  ],
  [
    'the mailbox',
    [
      { ...tied, work_email: 'ada.l+a@gmail.com' },
      { work_email: 'adal@gmail.com', ...old },
    ],
  ],
  ['the name and the company', [tied, { ...ada, ...old }]],
])('a no reaches a lead that only another lead ties to the row: by %s', async (_, people) => {
  const { days, result } = await importDetails(people, [
    { linkedin_url: linkedin, on: '2026-09-01' },
  ]);

  expect(days).toEqual(people.map(() => null));
  expect(result).toMatchObject({
    ...{ takenDateCount: 1, keptDateCount: 0, importedCount: 0 },
    rejections: [{ reason: taken }],
  });
});

test('a lead that was tied to the person later is reached by the next import', async () => {
  const people = [
    { ...ada, work_email: email, linkedin_url: linkedin },
    { name: 'A. L', company: 'Acme Ltd', work_email: email, ...old },
  ];

  const { days, result } = await importDetails(people, [{ linkedin_url: linkedin, on: null }]);

  expect(days).toEqual([null, null]);
  expect(result).toMatchObject({ takenDateCount: 1, rejections: [{ reason: taken }] });
});

test('a no does not go on from one namesake to the next one', async () => {
  const people = [
    tied,
    { ...ada, ...old },
    { ...ada, work_email: 'other@acme.example', ...old },
    { ...bob, work_email: 'bob@birch.example', ...old },
  ];

  const { days } = await importDetails(people, [{ linkedin_url: linkedin, on: '2026-09-01' }]);

  expect(days).toEqual([null, null, '2026-04-03', '2026-04-03']);
});

test('a date that was deleted on one lead does not come back on another lead of the person', async () => {
  const people = [
    { ...ada, work_email: email },
    { name: 'Ada L', company: 'Acme Ltd', work_email: email },
  ];
  const workspaceId = await createWorkspace(database);
  const list = await createLeadList(database, { workspaceId, fields: withDetails, leads: people });
  await database
    .update(sheetRows)
    .set({ deletedAgreementOn: '2026-04-03' })
    .where(eq(sheetRows.id, list.rowIds[1] ?? ''));
  const bring = (day: string) =>
    importLines(list, [{ cells: ['Ada', 'Acme', email, '', day, how] }], withDetails.map(toField));

  expect(await bring('2026-04-03')).toMatchObject({ updatedCount: 0 });
  expect(await bring('2026-04-04')).toMatchObject({ updatedCount: 1 });
});

test('a no does not reach a namesake with another email', async () => {
  const people = [email, 'other@acme.example'].map((address) => ({
    ...{ ...ada, work_email: address, ...old },
  }));

  const { days } = await importDetails(people, [{ ...ada, work_email: email, on: null }]);

  expect(days).toEqual([null, '2026-04-03']);
});

test('a person with two leads who agreed again counts once, as somebody with a new date', async () => {
  const row = { ...ada, work_email: email };

  const { days, result } = await importDetails(twoOfOne, [
    { ...row, on: '2026-05-01' },
    { ...row, ...agreed('2026-06-01') },
  ]);

  expect(days).toEqual(['2026-06-01', null]);
  expect(result).toMatchObject({ updatedCount: 1, takenDateCount: 0, keptDateCount: 0 });
});

test('a no reaches the list also when an earlier row of the file is the same new person', async () => {
  const known = { name: 'Ada', company: 'Acme', work_email: email, ...old };
  const spelled = { name: 'Ada Lovelace', company: 'Acme' };
  const byName = await importDetails(
    [known],
    [spelled, { ...spelled, work_email: email, on: '2026-09-01' }],
  );
  expect(byName.days).toEqual([null, null]);
  expect(byName.result).toMatchObject({ importedCount: 1, takenDateCount: 1 });

  const fresh = { ...spelled, linkedin_url: linkedin, ...agreed('2026-05-01') };
  const byAddress = await importDetails(
    [known],
    [fresh, { ...fresh, ...agreed(''), work_email: email, on: '2026-09-01' }],
  );
  expect(byAddress.days).toEqual([null, null]);
  expect(byAddress.result).toMatchObject({ importedCount: 1, datedCount: 0, takenDateCount: 1 });
});

test('a no in a later row reaches the lead that an earlier row tied to its email', async () => {
  const { days } = await importDetails(
    [{ ...ada, linkedin_url: linkedin, ...old }],
    [
      { ...ada, linkedin_url: linkedin, work_email: email },
      { ...bob, work_email: email, on: '2026-09-01' },
    ],
  );

  expect(days[0]).toBeNull();
});

test('a row that is left out takes a date away, and adds nobody', async () => {
  const people = [
    { ...ada, work_email: email, ...old },
    { ...bob, work_email: 'bob@birch.example', ...agreed('2026-10-01') },
  ];

  const { days, result } = await importDetails(
    people,
    [{ ...bob, name: 'Cleo', work_email: 'cleo@birch.example', ...agreed('2026-04-03') }],
    [
      { work_email: email, on: '2026-09-01', reason: 'No name' },
      { work_email: 'bob@birch.example', on: '2026-09-01', reason: 'No name' },
      { work_email: 'cleo@birch.example', on: '2026-09-01', reason: 'No name' },
      { work_email: 'dan@dune.example', on: '2026-09-01', reason: 'No name' },
    ],
  );

  expect(days).toEqual([null, '2026-10-01', null]);
  expect(result).toMatchObject({
    ...{ importedCount: 1, datedCount: 0, takenDateCount: 1, keptDateCount: 1, rejectedCount: 4 },
    rejections: [
      ...[{ reason: taken }, { reason: kept }, { reason: 'No name' }, { reason: 'No name' }],
    ],
  });
});

test('a file without a date names the people who keep theirs', async () => {
  const list = await openList([{ ...ada, ...agreed('2026-04-03') }, bob]);

  const lines = [unclear, unclear, { ...unclear, cells: ['Bob', 'Birch'] }];
  const result = await importLines(list, lines, targets.slice(0, 2));

  expect(result).toMatchObject({
    ...{ takenDateCount: 0, keptDateCount: 1, refusedCount: 0 },
    rejections: [{ reason: kept }, { reason: kept }, { reason: already }],
  });
});

test('a date that somebody types during the import stays', async () => {
  const list = await openList([{ ...ada, ...agreed('2026-04-03') }]);
  const held = Promise.withResolvers<true>();
  const finished = Promise.withResolvers<true>();
  const typing = database.transaction(async (transaction) => {
    await transaction
      .update(sheetRows)
      .set({ values: { 1: 'Ada', 2: 'Acme', 3: '2026-10-01', 4: how } })
      .where(eq(sheetRows.sheetId, list.sheetId));
    held.resolve(true);
    await finished.promise;
  });
  await held.promise;
  const importing = importLines(list, [saysNo('2026-09-01')]);
  await waitForLockWaits(database, 1);
  finished.resolve(true);
  await typing;

  expect(await importing).toMatchObject({ takenDateCount: 0, keptDateCount: 1 });
  expect(await listRowsByField(database, list.sheetId)).toEqual([
    { ...ada, ...agreed('2026-10-01') },
  ]);
});

test('a date that was taken away leaves the index, and the audience reads the list again', async () => {
  const list = await createLinkedAudience(database);
  await importLines(list, [agrees('2026-04-03')]);
  await indexAll();
  const later = new Date(Date.now() + 20 * minute);
  await database
    .update(audienceTargets)
    .set({ listReadAt: new Date(), syncedRevision: 1, requestedRevision: 1 })
    .where(eq(audienceTargets.id, list.targetId));
  await database
    .update(sheetStats)
    .set({ changedAt: new Date(Date.now() - 60 * minute) })
    .where(eq(sheetStats.sheetId, list.sheetId));
  const readTarget = async () => {
    await requestChangedLists(database, later);
    const [target] = await database
      .select({ revision: audienceTargets.requestedRevision })
      .from(audienceTargets)
      .where(eq(audienceTargets.id, list.targetId));
    return target?.revision;
  };
  expect(await readTarget()).toBe(1);

  await importLines(list, [saysNo(null)]);
  await indexAll();

  expect(
    await database
      .select({ day: leads.agreedToAdsOn, answer: leads.adsAgreement })
      .from(leads)
      .where(eq(leads.sheetId, list.sheetId)),
  ).toEqual([{ day: null, answer: null }]);
  expect(await readTarget()).toBe(2);
});

test('50,000 people who withdrew lose their date within 30 seconds', async () => {
  const workspaceId = await createWorkspace(database);
  const people = Array.from({ length: 50_000 }, (_, index) => [`Lead ${String(index)}`, 'Acme']);
  const { listId } = await importTestFile(database, {
    ...{ workspaceId, targets },
    rows: toRows(people.map((cells) => [...cells, '2026-04-03', how])),
  });
  const request = describeImport({
    ...{ workspaceId, targets, destination: { listId } },
    rows: toRows(people.map((cells) => [...cells, '', ''])).map((row) => ({
      ...row,
      dateProblem: 'refused' as const,
      withdrawal: { on: '2026-09-01' },
    })),
  });
  const started = Date.now();

  const result = await importLeads(database, request);

  expect(Date.now() - started).toBeLessThan(30_000);
  const importId = result.status === 'imported' ? result.importId : '';
  expect(
    await findImportResult(database, { workspaceId, importId, shownRejections: 0 }),
  ).toMatchObject({ importedCount: 0, rejectedCount: 50_000, takenDateCount: 50_000 });
  const marked = await database.$count(
    sheetRows,
    and(eq(sheetRows.sheetId, listId), eq(sheetRows.deletedAgreementOn, '2026-09-01')),
  );
  expect(marked).toBe(50_000);
});
