import { and, eq, sql } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  countWorkspaceContents,
  createBillingAccount,
  deleteWorkspace,
  findCredits,
  findDeletion,
  findRun,
  listPurgeableWorkspaces,
  purgeWorkspaceRecord,
  purgeWorkspaceSheets,
  recordStripeEvent,
  restoreWorkspace,
  startWorkspacePurge,
} from '../src/index.ts';
import { runs, workflows, workspaces } from '../src/schema/index.ts';
import { createAudience } from './audience-fixture.ts';
import { createFilledWorkspace } from './filled-workspace.ts';
import { openTestDatabase } from './open-test-database.ts';
import { startRunningRun } from './running-run.ts';
import { createEnrollmentFixture } from './workflow-fixture.ts';

const database = await openTestDatabase();
const at = new Date('2026-12-26T12:00:00Z');
const beforeThirtyDays = new Date('2026-12-26T11:59:00Z');
const afterThirtyDays = new Date('2026-12-26T12:01:00Z');

test('ends every run, turns workflows off, and lets no lookup start', async () => {
  const run = await startRunningRun(database);
  const { workspaceId, runId } = run;
  const stopping = await startRunningRun(database, { workspaceId });
  await stopping.stop();
  const { endingRunIds } = await deleteWorkspace(database, { workspaceId, at });

  expect(endingRunIds.toSorted()).toEqual([runId, stopping.runId].toSorted());
  expect((await findRun(database, { workspaceId, runId }))?.run.status).toBe('ending');
  expect(await run.reserve(0)).toEqual({ kind: 'run_not_running' });
  expect(await findCredits(database, { workspaceId, month: '2026-12-01' })).toMatchObject({
    monthlyMicros: null,
    allowanceMicros: 0,
  });
  expect(await findDeletion(database, workspaceId)).toMatchObject({
    name: 'Workspace',
    deletedAt: at,
    purgeStartedAt: null,
  });
});

test('turns the workflows of the workspace off, and no others', async () => {
  const fixture = await createEnrollmentFixture(database);
  const neighbour = await createEnrollmentFixture(database);
  const enable = (workflowId: string) =>
    database.update(workflows).set({ enabledSince: at }).where(eq(workflows.id, workflowId));
  await enable(fixture.workflowId);
  await enable(neighbour.workflowId);

  await deleteWorkspace(database, { workspaceId: fixture.workspaceId, at });

  const isOn = (workflowId: string) =>
    database.$count(
      workflows,
      and(eq(workflows.id, workflowId), sql`${workflows.enabledSince} is not null`),
    );
  expect(await isOn(fixture.workflowId)).toBe(0);
  expect(await isOn(neighbour.workflowId)).toBe(1);
});

test('keeps the first date when it is deleted twice', async () => {
  const { workspaceId } = await createFilledWorkspace(database);
  await deleteWorkspace(database, { workspaceId, at });
  await deleteWorkspace(database, { workspaceId, at: afterThirtyDays });

  expect(await findDeletion(database, workspaceId)).toMatchObject({ deletedAt: at });
});

test('restores until the purge starts, and exactly one of the two wins', async () => {
  const { workspaceId } = await createFilledWorkspace(database);
  expect(await restoreWorkspace(database, workspaceId)).toBe('not_deleted');
  await deleteWorkspace(database, { workspaceId, at });
  const purge = (deletedBefore: Date) =>
    startWorkspacePurge(database, { workspaceId, at, deletedBefore });
  expect(await purge(beforeThirtyDays)).toBe(false);
  expect(await restoreWorkspace(database, workspaceId)).toBe('restored');
  expect(await findDeletion(database, workspaceId)).toBeUndefined();

  await deleteWorkspace(database, { workspaceId, at });
  const [hasPurged, restored] = await Promise.all([
    purge(afterThirtyDays),
    restoreWorkspace(database, workspaceId),
  ]);

  expect(restored).toBe(hasPurged ? 'gone' : 'restored');
});

test('counts what goes with the workspace', async () => {
  const { workspaceId, sheetId } = await createEnrollmentFixture(database);
  await createAudience(database, workspaceId, sheetId);

  expect(await countWorkspaceContents(database, workspaceId)).toEqual({
    listCount: 1,
    workflowCount: 1,
    audienceCount: 1,
  });
});

async function countRecords() {
  const { rows } = await database.execute<{ name: string }>(
    sql`select table_name as name from information_schema.tables where table_schema = 'public' order by 1`,
  );
  return new Map(
    await Promise.all(
      rows.map(async ({ name }): Promise<[string, number]> => [
        name,
        await database.$count(sql.identifier(name).getSQL()),
      ]),
    ),
  );
}

test('the purge leaves no record behind in any table, also when it is repeated', async () => {
  const before = await countRecords();
  const { workspaceId, runId } = await createFilledWorkspace(database);
  await database.update(runs).set({ status: 'finished' }).where(eq(runs.id, runId));
  await createBillingAccount(database, { workspaceId, stripeCustomerId: 'cus_purged' });
  await recordStripeEvent(database, {
    id: 'evt_purged',
    type: 'invoice.paid',
    objectId: 'in_1',
    customerId: 'cus_purged',
  });
  await deleteWorkspace(database, { workspaceId, at });
  const listOwn = async () =>
    (await listPurgeableWorkspaces(database, { deletedBefore: afterThirtyDays })).filter(
      (workspace) => workspace.workspaceId === workspaceId,
    );
  expect(await listPurgeableWorkspaces(database, { deletedBefore: beforeThirtyDays })).not.toEqual(
    expect.arrayContaining([expect.objectContaining({ workspaceId })]),
  );
  expect(await listOwn()).toMatchObject([{ stripeCustomerId: 'cus_purged' }]);

  const request = { workspaceId, stripeCustomerId: 'cus_purged' };
  await purgeWorkspaceRecord(database, { ...request, stripeCustomerId: null });
  expect(await database.$count(workspaces, eq(workspaces.id, workspaceId))).toBe(1);
  await startWorkspacePurge(database, { workspaceId, at, deletedBefore: afterThirtyDays });
  await purgeWorkspaceSheets(database, workspaceId);
  await purgeWorkspaceSheets(database, workspaceId);
  await purgeWorkspaceRecord(database, request);
  await purgeWorkspaceRecord(database, request);

  expect(await countRecords()).toEqual(before);
});
