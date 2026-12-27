import { count, countDistinct, eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import { indexRows, lockWorkspaceLeads } from '../src/queries/leads.ts';
import { doNotContact, emailChecks, leads, people, personKeys } from '../src/schema/index.ts';
import { createLeadList, createWorkspace } from './lead-list.ts';
import type { TestLead } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';
import { startRunningRun } from './running-run.ts';
import { takeFirst } from './take-first.ts';
import { attempts, enrichedCells, lookups, sheetRows } from '../src/schema/index.ts';

const database = await openTestDatabase();

function index(workspaceId: string, rowIds: readonly string[]) {
  return database.transaction(async (transaction) => {
    await lockWorkspaceLeads(transaction, workspaceId);
    await indexRows(transaction, { workspaceId, rowIds });
  });
}

async function createIndexed(rows: readonly TestLead[], workspaceId?: string) {
  const list = await createLeadList(database, {
    workspaceId: workspaceId ?? (await createWorkspace(database)),
    leads: rows,
  });
  await index(list.workspaceId, list.rowIds);
  return list;
}

async function countPeople(workspaceId: string) {
  const [found] = await database
    .select({ people: countDistinct(leads.personId), leads: count(leads.rowId) })
    .from(leads)
    .where(eq(leads.workspaceId, workspaceId));
  return found;
}

const ada = { name: 'Ada Example', company: 'Acme GmbH' };

test('writes one typed record per lead', async () => {
  const list = await createLeadList(database, {
    workspaceId: await createWorkspace(database),
    fields: [
      'name',
      'company_domain',
      'country',
      'company_size',
      'work_email',
      'phone',
      'industry',
    ],
    leads: [
      {
        name: ' Ada ',
        company_domain: 'https://www.Acme.com/about',
        country: 'DE',
        company_size: '1,200 people',
        work_email: 'Ada@Acme.com',
        phone: 'n/a',
      },
    ],
  });

  await index(list.workspaceId, list.rowIds);

  expect(await database.select().from(leads).where(eq(leads.sheetId, list.sheetId))).toMatchObject([
    {
      name: 'Ada',
      companyDomain: 'acme.com',
      country: 'Germany',
      companySize: 1200,
      workEmail: 'ada@acme.com',
      phone: null,
      industry: null,
      isEmailVerified: false,
    },
  ]);
});

test('gives the same person one record of a person across lists, and repeats without change', async () => {
  const list = await createIndexed([
    ada,
    { ...ada, linkedin_url: 'https://linkedin.com/in/ada' },
    { ...ada, linkedin_url: 'https://linkedin.com/in/another-ada' },
    { name: 'Bob', company: 'Acme' },
  ]);
  const other = await createIndexed(
    [{ name: 'A. Example', linkedin_url: 'linkedin.com/in/ada' }],
    list.workspaceId,
  );
  expect(await countPeople(list.workspaceId)).toEqual({ people: 3, leads: 5 });

  const before = await database.select().from(personKeys);
  await index(list.workspaceId, [...list.rowIds, ...other.rowIds]);

  expect(await countPeople(list.workspaceId)).toEqual({ people: 3, leads: 5 });
  expect(await database.select().from(personKeys)).toEqual(before);
});

test('merges people into the oldest one when a lead joins them', async () => {
  const list = await createIndexed([
    { name: 'Ada', linkedin_url: 'linkedin.com/in/ada' },
    { name: 'A. Example', work_email: 'ada@acme.com' },
  ]);
  const oldest = takeFirst(
    await database
      .select({ id: people.id })
      .from(people)
      .where(eq(people.workspaceId, list.workspaceId))
      .orderBy(people.id),
  );

  await createIndexed(
    [{ linkedin_url: 'linkedin.com/in/ada', work_email: 'ada@acme.com' }],
    list.workspaceId,
  );

  expect(await countPeople(list.workspaceId)).toEqual({ people: 1, leads: 3 });
  expect(
    await database
      .select({ id: people.id })
      .from(people)
      .where(eq(people.workspaceId, list.workspaceId)),
  ).toEqual([oldest]);
});

test('never joins people of two workspaces', async () => {
  const first = await createIndexed([{ ...ada, work_email: 'ada@acme.com' }]);
  const second = await createIndexed([{ ...ada, work_email: 'ada@acme.com' }]);

  await index(second.workspaceId, first.rowIds);

  expect(await countPeople(first.workspaceId)).toEqual({ people: 1, leads: 1 });
  expect(await countPeople(second.workspaceId)).toEqual({ people: 1, leads: 1 });
});

test('removes the record of a deleted lead', async () => {
  const list = await createIndexed([ada, { name: 'Bob' }]);

  await list.remove(0);
  await index(list.workspaceId, list.rowIds);

  expect(await countPeople(list.workspaceId)).toMatchObject({ leads: 1 });
});

test('takes the check of an email from the lookup, for every lead with that email', async () => {
  const run = await startRunningRun(database);
  const { workspaceId, sheetId, emailColumnId, runId } = run;
  const rowId = run.rowIdAt(0);
  const lookupId = await run.send(0);
  await run.settle(0, lookupId);
  await database.update(lookups).set({ verification: 'verified' }).where(eq(lookups.id, lookupId));
  await database
    .insert(attempts)
    .values({ runId, rowId, pass: 1, position: 1, lookupId, outcome: 'accepted' })
    .onConflictDoUpdate({
      target: [attempts.runId, attempts.rowId, attempts.pass, attempts.position],
      set: { outcome: 'accepted' },
    });
  await database.insert(enrichedCells).values({
    sheetId,
    rowId,
    columnId: emailColumnId,
    status: 'found',
    runId,
    valueRunId: runId,
  });
  await database
    .update(sheetRows)
    .set({ values: { 1: 'ada@example.com' } })
    .where(eq(sheetRows.id, rowId));
  const copy = await createIndexed([{ name: 'Ada', work_email: 'ada@example.com' }], workspaceId);

  await index(workspaceId, [rowId]);

  expect(await database.select().from(emailChecks)).toMatchObject([
    { workspaceId, email: 'ada@example.com', verification: 'verified' },
  ]);
  const verified = await database
    .select({ rowId: leads.rowId })
    .from(leads)
    .where(eq(leads.isEmailVerified, true));
  expect(verified.map((lead) => lead.rowId).sort()).toEqual([rowId, ...copy.rowIds].sort());
});

test('remembers a person who opted out with every key of the lead', async () => {
  const run = await startRunningRun(database);
  const rowId = run.rowIdAt(0);
  const lookupId = await run.send(0);
  await run.settle(0, lookupId, { status: 'not_found', costMicros: 0 });
  await database
    .insert(attempts)
    .values({ runId: run.runId, rowId, pass: 1, position: 1, lookupId, outcome: 'opted_out' })
    .onConflictDoUpdate({
      target: [attempts.runId, attempts.rowId, attempts.pass, attempts.position],
      set: { outcome: 'opted_out' },
    });
  await database
    .update(sheetRows)
    .set({ values: { 1: 'opted@example.com' } })
    .where(eq(sheetRows.id, rowId));

  await index(run.workspaceId, [rowId]);

  expect(
    await database.select().from(doNotContact).where(eq(doNotContact.workspaceId, run.workspaceId)),
  ).toMatchObject([{ kind: 'email', key: 'opted@example.com' }]);
});
