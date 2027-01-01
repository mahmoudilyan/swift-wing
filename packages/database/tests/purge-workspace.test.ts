import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  deleteWorkspace,
  purgeWorkspaceRecord,
  purgeWorkspaceSheets,
  startWorkspacePurge,
} from '../src/index.ts';
import {
  audienceAdditions,
  audiencePermissions,
  billingAccounts,
  collectCounters,
  companyCountries,
  companyPreviews,
  companySearches,
  connections,
  connectionSignIns,
  creditMonths,
  doNotContact,
  doNotContactPhones,
  emailChecks,
  foundContacts,
  emailChoices,
  events,
  siteOtherHosts,
  leads,
  liveListLeads,
  notices,
  payments,
  people,
  peopleSearches,
  personKeys,
  sheets,
  signalHits,
  signalViews,
  siteEvents,
  waterfallVersions,
  workflowTests,
  workspaces,
  workspaceUsage,
} from '../src/schema/index.ts';
import { createAudience, newConnection } from './audience-fixture.ts';
import { openCalendly } from './calendly-fixture.ts';
import { openTestDatabase } from './open-test-database.ts';
import {
  createSignal,
  createSite,
  createVisitor,
  newHit,
  newPageSignal,
  newPageView,
} from './signal-fixture.ts';
import { takeFirst } from './take-first.ts';
import { createEnrollmentFixture, definition } from './workflow-fixture.ts';

const database = await openTestDatabase();

type Fixture = Awaited<ReturnType<typeof createEnrollmentFixture>>;

async function createPerson({ workspaceId, sheetId, rowId }: Fixture) {
  const { id: personId } = takeFirst(
    await database.insert(people).values({ workspaceId }).returning({ id: people.id }),
  );
  const key = { workspaceId, kind: 'email' as const, key: 'ada@example.com' };
  await database.insert(personKeys).values({ ...key, personId });
  const entryId = randomUUID();
  await database.insert(doNotContact).values({ ...key, entryId });
  await database
    .insert(doNotContactPhones)
    .values({ workspaceId, entryId, phone: '+966500000101' });
  await database
    .insert(foundContacts)
    .values({ workspaceId, kind: 'email', valueHash: 'hash', source: 'finder' });
  await database.insert(leads).values({ workspaceId, sheetId, rowId, personId });
  await database.insert(liveListLeads).values({ sheetId, rowId, personId, sourceRowId: rowId });
  await database
    .insert(emailChecks)
    .values({ workspaceId, email: 'ada@example.com', verification: 'verified' });
}

async function createAccounts({ workspaceId, sheetId, rowId, workflowId }: Fixture) {
  const { id: connectionId } = takeFirst(
    await database
      .insert(connections)
      .values(newConnection(workspaceId))
      .returning({ id: connections.id }),
  );
  const calendly = await openCalendly(database, workspaceId);
  await calendly.hear({});
  await database.insert(connectionSignIns).values({
    workspaceId,
    connectionId,
    userId: 'user_1',
    platform: 'linkedin',
    stateHash: randomUUID(),
    returnTo: '/ads',
    expiresAt: new Date(),
  });
  const { audienceId } = await createAudience(database, workspaceId, sheetId);
  await database.insert(audienceAdditions).values({ audienceId, rowId, workflowId });
  await database.insert(audiencePermissions).values({
    workspaceId,
    audienceId,
    audienceName: 'Buyers',
    kind: 'ads_use',
    wording: 'I may use these people for ads.',
    platforms: ['linkedin'],
    matchedBy: ['email'],
    givenBy: 'user_1',
    givenByName: 'Ada',
  });
}

async function createCompany({ workspaceId }: Fixture) {
  await database.insert(companyCountries).values({
    workspaceId,
    countries: ['DE', 'US'],
    givenBy: 'user_1',
    givenByName: 'Ada',
    givenAt: new Date(),
  });
}

async function createMoney({ workspaceId }: Fixture) {
  const month = { workspaceId, month: '2026-12-01' };
  await database.insert(workspaceUsage).values(month);
  await database.insert(creditMonths).values(month);
  await database
    .insert(billingAccounts)
    .values({ workspaceId, stripeCustomerId: `cus_${randomUUID()}` });
  await database.insert(payments).values({
    workspaceId,
    stripeInvoiceId: `in_${randomUUID()}`,
    kind: 'credits',
    creditMicros: 5_000_000,
    amountPaid: 5000,
    currency: 'usd',
    paidAt: new Date(),
  });
}

async function createActivity({ workspaceId, workflowId, sheetId, rowId }: Fixture) {
  await database.insert(events).values({ workspaceId, kind: 'lead_joined_list' });
  await database.insert(emailChoices).values({ workspaceId, clerkUserId: 'user_1' });
  await database.insert(notices).values({
    workspaceId,
    kind: 'failure',
    key: 'workflow',
    subject: 'A step failed',
    text: 'One lead stopped.',
    path: '/workflows',
  });
  await database.insert(peopleSearches).values({
    workspaceId,
    queryHash: 'hash',
    rules: { kind: 'group', id: 'all', match: 'all', rules: [] },
  });
  await database.insert(workflowTests).values({
    workspaceId,
    workflowId,
    sheetId,
    rowId,
    requestId: randomUUID(),
    userId: 'user_1',
    definition,
  });
}

async function createSignals({ workspaceId, sheetId, rowId, workflowId }: Fixture) {
  const siteId = await createSite(database, workspaceId);
  const site = { workspaceId, siteId };
  const visitorId = await createVisitor(database, site);
  await database.insert(siteEvents).values(newPageView({ ...site, visitorId }));
  await database
    .insert(collectCounters)
    .values({ siteId, kind: 'month', windowStart: new Date(), count: 1 });
  await database.insert(siteOtherHosts).values({ siteId, host: 'copy.example' });
  const signalId = await createSignal(database, {
    ...newPageSignal({ ...site, sheetId }),
    workflowId,
  });
  await database
    .insert(signalHits)
    .values({ ...newHit({ workspaceId, signalId }), sheetId, rowId });
  await database.insert(signalViews).values({ workspaceId, userId: 'user_1', seenAt: new Date() });
  const queryHash = randomUUID();
  await database.insert(companyPreviews).values({
    queryHash,
    query: {
      technologies: ['salla'],
      without: [],
      match: 'any',
      countries: ['SA'],
      includeUnknownCountry: true,
      seenWithinDays: 180,
      contact: 'any',
      needsProducts: false,
    },
  });
  await database.insert(companySearches).values({ workspaceId, queryHash, isPaid: true });
}

async function listFilledTables(workspaceId: string) {
  const { rows } = await database.execute<{ name: string }>(sql`
    select table_name as name from information_schema.columns
    where table_schema = 'public' and column_name = 'workspace_id' order by table_name
  `);
  const totals = await Promise.all(
    rows.map(async ({ name }) => ({
      name,
      total: await database.$count(
        sql.identifier(name).getSQL(),
        sql`workspace_id = ${workspaceId}`,
      ),
    })),
  );
  return totals.flatMap(({ name, total }) => (total === 0 ? [] : [name]));
}

async function fillEverything() {
  const fixture = await createEnrollmentFixture(database);
  await createPerson(fixture);
  await createAccounts(fixture);
  await createCompany(fixture);
  await createMoney(fixture);
  await createActivity(fixture);
  await createSignals(fixture);
  return fixture;
}

test('the purge of a deleted workspace removes all of its data, and nothing of others', async () => {
  const { workspaceId } = await fillEverything();
  const neighbour = await createEnrollmentFixture(database);
  const neighbourTables = await listFilledTables(neighbour.workspaceId);
  const at = new Date('2026-12-26T12:00:00Z');
  await deleteWorkspace(database, { workspaceId, at });
  await startWorkspacePurge(database, {
    workspaceId,
    at,
    deletedBefore: new Date('2026-12-27T12:00:00Z'),
  });

  await purgeWorkspaceSheets(database, workspaceId);
  await purgeWorkspaceRecord(database, { workspaceId, stripeCustomerId: null });

  expect(await listFilledTables(workspaceId)).toEqual([]);
  expect(await database.$count(collectCounters)).toBe(0);
  expect(await database.$count(companyPreviews)).toBe(1);
  expect(await listFilledTables(neighbour.workspaceId)).toEqual(neighbourTables);
});

test('leaves nothing of a workspace once its lists and the workspace are deleted', async () => {
  const { workspaceId, sheetId } = await fillEverything();
  const neighbour = await createEnrollmentFixture(database);
  const neighbourTables = await listFilledTables(neighbour.workspaceId);
  expect(await listFilledTables(workspaceId)).toHaveLength(34);

  await database.delete(waterfallVersions).where(eq(waterfallVersions.sheetId, sheetId));
  await database.delete(sheets).where(eq(sheets.id, sheetId));
  await database.delete(workspaces).where(eq(workspaces.id, workspaceId));

  expect(await listFilledTables(workspaceId)).toEqual([]);
  expect(await listFilledTables(neighbour.workspaceId)).toEqual(neighbourTables);
});
