import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { expect, test } from 'vitest';
import { createEmptyList, editCell, listLiveColumns } from '../src/index.ts';
import { findFoundContacts, markFoundContacts } from '../src/queries/found-contacts.ts';
import type { FoundContact } from '../src/queries/found-contacts.ts';
import { addLeadToList } from '../src/queries/move-lead.ts';
import { createLeadList as createListOfLeads } from '../src/queries/live-lists.ts';
import { foundContacts, sheetColumns, sheetRows } from '../src/schema/index.ts';
import {
  createEnrichedList,
  createWorkspace,
  finishRow,
  firstEndpointId,
  openRun,
  rowAt,
} from './enriched-list.ts';
import { importTestFile, toField, toRows } from './import-file.ts';
import { openTestDatabase } from './open-test-database.ts';
import { indexAll, readIndexOrigins, readOrigins } from './read-by-field.ts';
import { takeFirst } from './take-first.ts';

const database = await openTestDatabase();
const fields = ['name', 'phone', 'country'] as const;
type Field = (typeof fields)[number];
type Person = Partial<Record<Field, string>>;
const phone = '+966500000101';
const source = 'dialer';
const found = { phone: source };

const markPhone = (workspaceId: string, contact: Partial<FoundContact> = {}) =>
  database.transaction((transaction) =>
    markFoundContacts(transaction, workspaceId, [
      { kind: 'phone', value: phone, source, ...contact },
    ]),
  );

async function importPerson(workspaceId: string, person: Person) {
  const { listId } = await importTestFile(database, {
    workspaceId,
    targets: fields.map(toField),
    rows: toRows([fields.map((field) => person[field] ?? '')]),
  });
  await indexAll(database);
  return listId;
}

async function readRowId(sheetId: string) {
  const rows = await database.select().from(sheetRows).where(eq(sheetRows.sheetId, sheetId));
  return takeFirst(rows).id;
}

async function type(workspaceId: string, sheetId: string, field: Field, value: string | null) {
  const columns = await listLiveColumns(database, sheetId);
  await editCell(database, {
    ...{ workspaceId, rowId: await readRowId(sheetId), value },
    columnId: columns.find((column) => column.field === field)?.id ?? '',
  });
}

async function readBoth(sheetId: string) {
  const typed = await readOrigins(database, sheetId);
  await indexAll(database);
  expect(await readOrigins(database, sheetId)).toEqual(typed);
  expect(await readIndexOrigins(database, sheetId)).toEqual(typed);
  return typed;
}

async function openPhoneList(workspaceId: string) {
  const list = await createEnrichedList(database, {
    workspaceId,
    output: 'phone_number',
    leads: [['Ada', 'Acme']],
  });
  await database.insert(sheetColumns).values({
    ...{ sheetId: list.sheetId, key: 90, kind: 'text', position: 90 },
    ...{ name: 'Country', field: 'country' },
  });
  return list;
}

const spellings = ['+٩٦٦٥٠٠٠٠٠١٠١', '٠٥٠٠٠٠٠١٠١', '+۹۶۶۵۰۰۰۰۰۱۰۱', '۰۵۰ ۰۰۰ ۰۱۰۱'];

test.each(spellings)('%s is known as found when it is typed', async (typed) => {
  const workspaceId = await createWorkspace(database);
  const sheetId = await importPerson(workspaceId, { name: 'Ada', country: 'Saudi Arabia' });
  await markPhone(workspaceId);

  await type(workspaceId, sheetId, 'phone', typed);

  expect(await readBoth(sheetId)).toEqual([found]);
});

test.each(spellings)('%s typed over the same found number keeps its source', async (typed) => {
  const workspaceId = await createWorkspace(database);
  await markPhone(workspaceId);
  const sheetId = await importPerson(workspaceId, { phone, country: 'Saudi Arabia' });

  await type(workspaceId, sheetId, 'phone', typed);

  expect(await readBoth(sheetId)).toEqual([found]);
});

test.each(spellings)('%s is remembered when it is found', async (value) => {
  const workspaceId = await createWorkspace(database);
  await markPhone(workspaceId, { value, country: 'Saudi Arabia' });

  const sheetId = await importPerson(workspaceId, { phone });

  expect(await readBoth(sheetId)).toEqual([found]);
});

test('a national number in Arabic digits without a country is known in the same spelling', async () => {
  const workspaceId = await createWorkspace(database);
  await markPhone(workspaceId, { value: '٠٥٠٠٠٠٠١٠١' });

  const contacts = ['0500000101', '۰۵۰۰۰۰۰۱۰۱'].map((value) => ({ kind: 'phone' as const, value }));

  expect(await findFoundContacts(database, workspaceId, contacts)).toMatchObject([
    { source },
    { source },
  ]);
  expect(await database.$count(foundContacts, eq(foundContacts.workspaceId, workspaceId))).toBe(1);
});

test('a national number typed after it was found gets its source with the country', async () => {
  const workspaceId = await createWorkspace(database);
  const sheetId = await importPerson(workspaceId, { name: 'Old', country: 'Germany' });
  await markPhone(workspaceId);

  await type(workspaceId, sheetId, 'phone', '0500000101');
  expect(await readBoth(sheetId)).toEqual([{}]);
  await type(workspaceId, sheetId, 'country', 'Saudi Arabia');

  expect(await readBoth(sheetId)).toEqual([found]);
});

test('a national number that the customer had first stays their own with the country', async () => {
  const workspaceId = await createWorkspace(database);
  const imported = await importPerson(workspaceId, { phone: '0500000101' });
  const typed = await importPerson(workspaceId, { name: 'Ada' });
  await type(workspaceId, typed, 'phone', '0500000101');
  await markPhone(workspaceId);

  for (const sheetId of [imported, typed]) {
    await type(workspaceId, sheetId, 'phone', '050 000 0101');
    await type(workspaceId, sheetId, 'country', 'Saudi Arabia');
    expect(await readBoth(sheetId)).toEqual([{}]);
  }
});

test('a phone typed in the same millisecond, just before it was found, stays the own one', async () => {
  const workspaceId = await createWorkspace(database);
  const sheetId = await importPerson(workspaceId, { phone: '0500000101' });
  await markPhone(workspaceId);
  await database
    .update(foundContacts)
    .set({ foundAt: sql`'2030-01-01 00:00:00.000900+00'` })
    .where(eq(foundContacts.workspaceId, workspaceId));
  await database
    .update(sheetRows)
    .set({ phoneTypedAt: sql`'2030-01-01 00:00:00.000400+00'` })
    .where(eq(sheetRows.sheetId, sheetId));

  await type(workspaceId, sheetId, 'country', 'Saudi Arabia');

  expect(await readBoth(sheetId)).toEqual([{}]);
});

test.each([false, true])(
  'a copy knows that its phone was typed later, from a saved search: %s',
  async (isSaved) => {
    const workspaceId = await createWorkspace(database);
    const sheetId = await importPerson(workspaceId, { name: 'Sara', country: 'Germany' });
    await markPhone(workspaceId);
    await type(workspaceId, sheetId, 'phone', '0500000101');
    await indexAll(database);
    const saved = await createListOfLeads(database, {
      ...{ workspaceId, requestId: randomUUID(), name: 'Sara', isLive: true },
      rules: {
        ...{ kind: 'group', id: 'all', match: 'all' },
        rules: [{ kind: 'rule', id: 'name', field: 'name', operator: 'any_of', values: ['Sara'] }],
      },
    });
    const savedId = 'listId' in saved ? saved.listId : '';
    const fromId = isSaved ? savedId : sheetId;
    const targetSheetId = randomUUID();
    await createEmptyList(database, { workspaceId, requestId: targetSheetId, name: 'Target' });
    const rowId = await readRowId(fromId);
    const move = { workspaceId, sheetId: fromId, rowId, targetSheetId };
    expect(await database.transaction((transaction) => addLeadToList(transaction, move))).toBe(
      'added',
    );

    await type(workspaceId, targetSheetId, 'country', 'Saudi Arabia');

    expect(await readBoth(targetSheetId)).toEqual([found]);
  },
);

test('a corrected country of a found phone takes nothing from leads that were there first', async () => {
  const workspaceId = await createWorkspace(database);
  const own = await importPerson(workspaceId, { phone: '+971500000101' });
  const list = await openPhoneList(workspaceId);
  const rowId = rowAt(list, 0);
  await type(workspaceId, list.sheetId, 'country', 'Saudi Arabia');
  const run = await list.startRun();
  await openRun(database, run);
  await finishRow(database, { ...run, rowId }, 'found', '0500000101');
  await indexAll(database);
  expect(await readIndexOrigins(database, own)).toEqual([{}]);

  await type(workspaceId, list.sheetId, 'country', 'United Arab Emirates');

  await indexAll(database);
  expect(await readBoth(own)).toEqual([{}]);
  const later = await importPerson(workspaceId, { phone: '+971500000101' });
  expect(await readBoth(later)).toEqual([{ phone: firstEndpointId }]);
});
