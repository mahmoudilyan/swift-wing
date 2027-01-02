import { randomUUID } from 'node:crypto';
import type { CollectedEvent, RuleGroup } from '@swift-wing/shared';
import { eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import { createEmptyList, recordMeetingHits } from '../src/index.ts';
import { markFoundContacts } from '../src/queries/found-contacts.ts';
import { createLeadList as createListOfLeads } from '../src/queries/live-lists.ts';
import { addLeadToList } from '../src/queries/move-lead.ts';
import { sheetColumns, sheetRows } from '../src/schema/index.ts';
import { openCalendly } from './calendly-fixture.ts';
import { importTestFile, toField, toRows } from './import-file.ts';
import { createLeadList } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';
import { indexAll, readIndexOrigins, readOrigins } from './read-by-field.ts';
import { inMinutes, openSignalWorld, sendForm } from './signal-world.ts';

const database = await openTestDatabase();
const email = 'sara@noor.example';
const source = 'finder';
const saras: RuleGroup = {
  ...{ kind: 'group', id: 'all', match: 'all' },
  rules: [{ kind: 'rule', id: 'name', field: 'name', operator: 'any_of', values: ['Sara'] }],
};

function identify(given: string): CollectedEvent {
  return { id: randomUUID(), kind: 'identify', email: given };
}

async function openFoundWorld() {
  const world = await openSignalWorld(database);
  const { workspaceId } = world;
  const other = await openSignalWorld(database);
  async function addFound(workspace: string) {
    await database.transaction((transaction) =>
      markFoundContacts(transaction, workspace, [
        { kind: 'email', value: email, source },
        { kind: 'email', value: 'omar@noor.example', source },
        { kind: 'name', value: 'Sara Ali', source: 'people_search' },
      ]),
    );
    const { listId } = await importTestFile(database, {
      workspaceId: workspace,
      targets: [toField('name'), toField('work_email')],
      rows: toRows([
        ['Sara', 'Sara@Noor.example'],
        ['Omar', 'omar@noor.example'],
      ]),
    });
    return listId;
  }
  const foundId = await addFound(workspaceId);
  const strangerId = await addFound(other.workspaceId);
  await indexAll(database);
  return {
    ...{ ...world, foundId, strangerId },
    importAgain: async () => {
      const { listId } = await importTestFile(database, {
        workspaceId,
        targets: [toField('work_email')],
        rows: toRows([[email], ['omar@noor.example']]),
      });
      return readOrigins(database, listId);
    },
  };
}

const found = { work_email: source };

test('an email from the script of the customer keeps its source', async () => {
  const world = await openFoundWorld();
  await world.trackPages({}, 1);
  const visitorId = randomUUID();
  await world.visit(visitorId, [identify(email)]);
  await world.viewPricing(visitorId, 1);

  expect(await world.recordAt(inMinutes(40))).toMatchObject({ recorded: 1, errors: [] });

  expect(await readOrigins(database, world.sheetId)).toEqual([found]);
  expect(await readOrigins(database, world.foundId)).toEqual([found, found]);
  expect(await world.importAgain()).toEqual([found, found]);
});

test('a page view after a form with a private address does not confirm the email of the script', async () => {
  const world = await openFoundWorld();
  await world.trackPages({}, 1);
  const visitorId = randomUUID();
  await world.visit(visitorId, [identify(email), sendForm('sara.private@gmail.com')]);
  await world.viewPricing(visitorId, 1);

  expect(await world.recordAt(inMinutes(40))).toMatchObject({ recorded: 1, errors: [] });

  expect(await readOrigins(database, world.sheetId)).toEqual([found]);
  expect(await readOrigins(database, world.foundId)).toEqual([found, found]);
  expect(await world.importAgain()).toEqual([found, found]);
});

test('a form makes the email the own one of the customer, in every list', async () => {
  const world = await openFoundWorld();
  const { foundId, workspaceId } = world;
  const saved = await createListOfLeads(database, {
    ...{ workspaceId, requestId: randomUUID(), name: 'Sara', isLive: true, rules: saras },
  });
  const savedId = 'listId' in saved ? saved.listId : '';
  const targetSheetId = randomUUID();
  await createEmptyList(database, { workspaceId, requestId: targetSheetId, name: 'Target' });
  const [row] = await database
    .select()
    .from(sheetRows)
    .where(eq(sheetRows.sheetId, foundId))
    .orderBy(sheetRows.position);
  await database.transaction((transaction) =>
    addLeadToList(transaction, {
      workspaceId,
      sheetId: foundId,
      rowId: row?.id ?? '',
      targetSheetId,
    }),
  );
  await indexAll(database);
  expect(await readOrigins(database, savedId)).toEqual([found]);
  expect(await readOrigins(database, targetSheetId)).toEqual([found]);
  await world.trackForms();
  await world.visit(randomUUID(), [sendForm(email)]);

  expect(await world.recordAt(inMinutes(10))).toMatchObject({ recorded: 1, errors: [] });

  const check = async () => {
    expect(await readOrigins(database, world.sheetId)).toEqual([{}]);
    expect(await readOrigins(database, foundId)).toEqual([{}, found]);
    expect(await readIndexOrigins(database, foundId)).toEqual([{}, found]);
    expect(await readOrigins(database, savedId)).toEqual([{}]);
    expect(await readOrigins(database, targetSheetId)).toEqual([{}]);
    expect(await readIndexOrigins(database, targetSheetId)).toEqual([{}]);
    expect(await readOrigins(database, world.strangerId)).toEqual([found, found]);
  };
  await check();
  await indexAll(database);
  await check();
  expect(await world.importAgain()).toEqual([{}, found]);
});

test('a form confirms the email too when its lead is in the list already', async () => {
  const world = await openFoundWorld();
  await world.trackForms({ sheetId: world.foundId, mostPerDay: 1 });
  await world.visit(randomUUID(), [sendForm(email)]);
  await world.visit(randomUUID(), [sendForm('omar@noor.example')]);

  await world.recordAt(inMinutes(10));

  expect(await readOrigins(database, world.foundId)).toEqual([{}, {}]);
});

test('a founder column loses the source of a confirmed email as well', async () => {
  const world = await openFoundWorld();
  const list = await createLeadList(database, {
    workspaceId: world.workspaceId,
    fields: ['company'],
    leads: [{ company: 'Noor' }],
  });
  await database.insert(sheetColumns).values({
    ...{ sheetId: list.sheetId, key: 2, kind: 'text', position: 2 },
    ...{ name: 'Personal email', field: 'personal_email' },
  });
  await database
    .update(sheetRows)
    .set({ values: { 1: 'Noor', 2: email }, origins: { 2: source } })
    .where(eq(sheetRows.sheetId, list.sheetId));
  await world.trackForms();
  await world.visit(randomUUID(), [sendForm(email)]);

  await world.recordAt(inMinutes(10));

  expect(await readOrigins(database, list.sheetId)).toEqual([{}]);
});

test.each(['booked', 'cancelled'] as const)('a %s meeting', async (change) => {
  const world = await openFoundWorld();
  const calendly = await openCalendly(database, world.workspaceId);
  await world.track({ kind: 'meeting', change: 'any' });
  await calendly.hear({ email, personName: 'Sara Ali', change });

  await recordMeetingHits(database, { at: inMinutes(1), limit: 10 });

  const isBooked = change === 'booked';
  expect(await readOrigins(database, world.sheetId)).toEqual([
    isBooked ? {} : { name: 'people_search', ...found },
  ]);
  expect(await readOrigins(database, world.foundId)).toEqual([isBooked ? {} : found, found]);
  expect(await world.importAgain()).toEqual([isBooked ? {} : found, found]);
});
