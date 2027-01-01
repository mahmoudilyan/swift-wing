import { randomUUID } from 'node:crypto';
import { leadKeys } from '@swift-wing/shared';
import { eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  addLeadsToDoNotContact,
  addRunLeadToDoNotContact,
  addToDoNotContact,
  countDoNotContact,
  isDoNotContact,
  readAudienceLeads,
  readOptOutMark,
  requestOptOuts,
  saveAttemptOutcome,
} from '../src/index.ts';
import { findBlockedPhones } from '../src/queries/blocked-phones.ts';
import {
  audienceTargets,
  doNotContact,
  doNotContactPhones,
  leads as leadRecords,
  sheetRows,
} from '../src/schema/index.ts';
import { createLinkedAudience } from './audience-fixture.ts';
import { createEnrichedList, openRun, reserveFirst, rowAt } from './enriched-list.ts';
import { createLeadList, createWorkspace } from './lead-list.ts';
import type { TestLead } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';
import { indexAll } from './read-by-field.ts';

const database = await openTestDatabase();
const fields = ['name', 'company', 'work_email', 'phone', 'country', 'linkedin_url'] as const;
const phone = '+966500000101';
const ada = { name: 'Ada', company: 'Acme', work_email: 'ada@acme.com', phone };
const bob = { name: 'Bob', company: 'Acme', work_email: 'bob@acme.com', phone };

async function addList(workspaceId: string, leads: readonly TestLead[]) {
  const list = await createLeadList(database, { workspaceId, fields, leads });
  await indexAll(database);
  return {
    ...list,
    block: (...rowIds: string[]) =>
      addLeadsToDoNotContact(database, { workspaceId, sheetId: list.sheetId, rowIds }),
  };
}

async function listPhones(workspaceId: string) {
  const found = await database
    .select({ phone: doNotContactPhones.phone })
    .from(doNotContactPhones)
    .where(eq(doNotContactPhones.workspaceId, workspaceId))
    .orderBy(doNotContactPhones.phone);
  return found.map((blocked) => blocked.phone);
}

const isListed = (workspaceId: string, lead: TestLead) =>
  isDoNotContact(database, { workspaceId, leadKeys: leadKeys(lead) });

test('the list way stores the phone, and a colleague with the phone stays another person', async () => {
  const workspaceId = await createWorkspace(database);
  const local = { ...ada, phone: '050 000 0101', country: 'Saudi Arabia' };
  const { block, rowIds } = await addList(workspaceId, [local, bob]);

  expect(await block(rowIds[0] ?? '')).toBe(1);
  await indexAll(database);

  expect(await listPhones(workspaceId)).toEqual([phone]);
  expect([await isListed(workspaceId, ada), await isListed(workspaceId, bob)]).toEqual([
    true,
    false,
  ]);
  const people = await database
    .selectDistinct({ personId: leadRecords.personId })
    .from(leadRecords)
    .where(eq(leadRecords.workspaceId, workspaceId));
  expect(people).toHaveLength(2);
  expect(
    await findBlockedPhones(database, { workspaceId, phones: [phone, '+4930123456'] }),
  ).toEqual(new Set([phone]));
  const stranger = { workspaceId: await createWorkspace(database), phones: [phone] };
  expect(await findBlockedPhones(database, stranger)).toEqual(new Set());

  expect(await block(rowIds[1] ?? '')).toBe(1);
  expect(await countDoNotContact(database, workspaceId)).toBe(2);
  expect(await listPhones(workspaceId)).toEqual([phone, phone]);
});

test('the phones of a person in other lists are stored too', async () => {
  const workspaceId = await createWorkspace(database);
  await addList(workspaceId, [{ ...ada, phone: '+4930123456' }]);
  const { block, rowIds } = await addList(workspaceId, [ada]);

  await block(...rowIds);

  expect(await listPhones(workspaceId)).toEqual(['+4930123456', phone]);
});

test('blocking a lead before its list is indexed stores the phones of the person too', async () => {
  const workspaceId = await createWorkspace(database);
  await addList(workspaceId, [
    { name: 'Ada', company: 'Acme', work_email: ada.work_email, phone },
    { name: 'Cleo', company: 'Acme', phone: '+4930123456' },
    { ...bob, phone: '+4930123457' },
  ]);
  const { rowIds, sheetId } = await createLeadList(database, {
    workspaceId,
    fields,
    leads: [{ work_email: ada.work_email }, { name: 'Cleo', company: 'Acme' }],
  });
  expect(await addLeadsToDoNotContact(database, { workspaceId, sheetId, rowIds })).toBe(2);

  await indexAll(database);

  expect(await listPhones(workspaceId)).toEqual(['+4930123456', phone]);
  expect(await isListed(workspaceId, bob)).toBe(false);
});

test.each(['before', 'after'])(
  'leads that are joined later are one blocked person, blocked %s that',
  async (when) => {
    const workspaceId = await createWorkspace(database);
    const linkedin = 'https://linkedin.com/in/ada';
    const first = await addList(workspaceId, [{ name: 'Ada Lane', work_email: ada.work_email }]);
    const block = () => first.block(...first.rowIds);
    if (when === 'before') {
      await block();
    }
    await addList(workspaceId, [{ work_email: ada.work_email, linkedin_url: linkedin }]);
    const last = await addList(workspaceId, [{ linkedin_url: linkedin, phone }, bob]);
    if (when === 'after') {
      await block();
    }
    await indexAll(database);

    expect(await listPhones(workspaceId)).toEqual([phone]);
    expect(await countDoNotContact(database, workspaceId)).toBe(1);
    const { leads } = await readAudienceLeads(database, {
      ...{ workspaceId, sheetId: last.sheetId, after: null, limit: 10, findsOwnDetails: false },
    });
    expect(leads.map(({ isOptedOut }) => isOptedOut)).toEqual([true, false]);
  },
);

test('everybody with a name that was blocked alone is blocked, in all their leads', async () => {
  const workspaceId = await createWorkspace(database);
  const names = { name: 'Ada', company: 'Acme' };
  const first = await addList(workspaceId, [names]);
  await first.block(...first.rowIds);

  await addList(workspaceId, [{ ...names, work_email: 'ada.one@acme.com', phone }]);
  await addList(workspaceId, [{ ...names, work_email: 'ada.two@acme.com' }]);

  expect(await listPhones(workspaceId)).toEqual([phone]);
  for (const email of ['ada.one@acme.com', 'ada.two@acme.com']) {
    expect(await isListed(workspaceId, { ...names, work_email: email })).toBe(true);
    expect(await isListed(workspaceId, { work_email: email })).toBe(true);
  }
});

async function openRunOfAda() {
  const list = await createEnrichedList(database, { leads: [['Ada', 'Acme']] });
  const rowId = rowAt(list, 0);
  await addList(list.workspaceId, [{ name: 'Ada', company: 'Acme', phone }]);
  const run = await list.startRun();
  await openRun(database, run);
  return { ...list, run: { ...run, rowId } };
}

test('the way of a run stores the phone', async () => {
  const { run, workspaceId } = await openRunOfAda();

  expect(await addRunLeadToDoNotContact(database, run)).toBe(true);

  expect(await listPhones(workspaceId)).toEqual([phone]);
});

async function optOutAtProvider(run: Awaited<ReturnType<typeof openRunOfAda>>['run']) {
  await reserveFirst(database, run);
  await saveAttemptOutcome(database, { ...run, pass: 1, position: 1, outcome: 'opted_out' });
  await database
    .update(sheetRows)
    .set({ updatedAt: new Date(), values: { 1: 'Ada', 2: 'Acme', 9: 'changed' } })
    .where(eq(sheetRows.id, run.rowId));
  await indexAll(database);
}

test('the way of the index stores the phone', async () => {
  const { run, workspaceId } = await openRunOfAda();

  await optOutAtProvider(run);

  expect(await isListed(workspaceId, { name: 'Ada', company: 'Acme' })).toBe(true);
  expect(await listPhones(workspaceId)).toEqual([phone]);
});

test.each(['list', 'run', 'index'])(
  'the way of the %s leaves somebody with the same name and another known email free',
  async (way) => {
    const { run, sheetId, workspaceId } = await openRunOfAda();
    const [one, two] = ['ada.one@acme.com', 'ada.two@acme.com'];
    const names = { name: 'Ada', company: 'Acme' };
    await addList(workspaceId, [{ ...names, work_email: one }]);
    await addList(workspaceId, [{ ...names, work_email: two }]);
    await addList(workspaceId, [{ work_email: two, phone: '+966500000109' }]);

    if (way === 'list') {
      await addLeadsToDoNotContact(database, { workspaceId, sheetId, rowIds: [run.rowId] });
    } else if (way === 'run') {
      await addRunLeadToDoNotContact(database, run);
    } else {
      await optOutAtProvider(run);
    }
    const last = await addList(workspaceId, [
      { ...names, work_email: two },
      { ...names, work_email: one },
    ]);

    expect(await isListed(workspaceId, names)).toBe(true);
    expect(await isListed(workspaceId, { work_email: one })).toBe(true);
    expect(await isListed(workspaceId, { work_email: two })).toBe(false);
    expect(await listPhones(workspaceId)).toEqual([phone]);
    const { leads } = await readAudienceLeads(database, {
      ...{ workspaceId, sheetId: last.sheetId, after: null, limit: 10, findsOwnDetails: false },
    });
    expect(leads.map(({ isOptedOut }) => isOptedOut)).toEqual([false, true]);
  },
);

test('an entry from before gets the phone when its lead is indexed', async () => {
  const workspaceId = await createWorkspace(database);
  await database.insert(doNotContact).values({
    ...{ workspaceId, entryId: randomUUID(), createdAt: new Date('2026-12-01') },
    ...{ kind: 'email', key: 'ada@acme.com' },
  });

  await addList(workspaceId, [
    ada,
    { ...bob, phone: '+4930123456' },
    { work_email: ada.work_email },
  ]);
  await addList(workspaceId, [ada]);

  expect(await listPhones(workspaceId)).toEqual([phone]);
});

test('a lead with a phone and nothing else to know it by is blocked once', async () => {
  const workspaceId = await createWorkspace(database);
  const { block, rowIds } = await addList(workspaceId, [{ name: 'Ada', phone }, { name: 'Bob' }]);

  expect(await block(...rowIds)).toBe(1);
  expect(await block(...rowIds)).toBe(1);

  expect(await listPhones(workspaceId)).toEqual([phone]);
  expect(await countDoNotContact(database, workspaceId)).toBe(1);
  expect(await isListed(workspaceId, bob)).toBe(false);
});

test('a phone goes along when two entries are one person, and goes with its entry', async () => {
  const workspaceId = await createWorkspace(database);
  const email = { kind: 'email' as const, key: 'ada@acme.com' };
  const linkedin = { kind: 'linkedin' as const, key: 'ada' };
  const block = (leadKey: typeof email | typeof linkedin, ...phones: string[]) =>
    addToDoNotContact(database, { workspaceId, leadKeys: [leadKey], phones });
  await block(email, phone);
  await block(linkedin, phone, '+4930123456');
  await addToDoNotContact(database, { workspaceId, leadKeys: [email, linkedin] });

  expect(await listPhones(workspaceId)).toEqual(['+4930123456', phone]);
  await database.delete(doNotContact).where(eq(doNotContact.key, 'ada'));
  expect(await listPhones(workspaceId)).toEqual(['+4930123456', phone]);
  await database.delete(doNotContact).where(eq(doNotContact.key, 'ada@acme.com'));
  expect(await listPhones(workspaceId)).toEqual([]);
});

test('a phone added to an old entry is something new for the audiences', async () => {
  const { targetId, workspaceId } = await createLinkedAudience(database);
  const key = { workspaceId, kind: 'email' as const, key: 'ada@acme.com' };
  const longAgo = new Date(Date.now() - 86_400_000);
  const entryId = randomUUID();
  await database.insert(doNotContact).values({ ...key, entryId, createdAt: longAgo });
  await database
    .update(audienceTargets)
    .set({
      syncedRevision: 1,
      externalAudienceId: 'audience',
      listReadAt: new Date(Date.now() - 3_600_000),
    })
    .where(eq(audienceTargets.id, targetId));
  const ask = () => requestOptOuts(database, { at: new Date(), platformsSetUp: ['linkedin'] });
  const mark = await readOptOutMark(database, workspaceId);
  expect(await ask()).toEqual([]);

  await addToDoNotContact(database, { workspaceId, leadKeys: [key], phones: [phone] });

  expect(await readOptOutMark(database, workspaceId)).not.toBe(mark);
  expect(await ask()).toEqual([targetId]);
});
