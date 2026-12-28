import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import { ensureWorkspace, recordEvents } from '../src/index.ts';
import type { NewEvent } from '../src/index.ts';
import { events } from '../src/schema/index.ts';
import { openTestDatabase } from './open-test-database.ts';

const database = await openTestDatabase();

function createWorkspace() {
  return ensureWorkspace(database, {
    clerkOrganizationId: `org_${randomUUID()}`,
    monthlyAllowanceMicros: null,
  });
}

function record(...newEvents: NewEvent[]) {
  return database.transaction((transaction) => recordEvents(transaction, newEvents));
}

function readEvents(workspaceId: string) {
  return database
    .select()
    .from(events)
    .where(eq(events.workspaceId, workspaceId))
    .orderBy(asc(events.id));
}

test('records what happened, open for delivery', async () => {
  const workspaceId = await createWorkspace();
  const [sheetId, rowId, runId] = [randomUUID(), randomUUID(), randomUUID()];
  const found = { workspaceId, sheetId, rowIds: [rowId], runId, output: 'work_email' } as const;

  await record(
    { ...found, kind: 'value_found', verification: 'verified' },
    { ...found, kind: 'lookup_found_nothing' },
  );

  const open = { attempts: 0, retryAt: null, deliveredAt: null, failedAt: null, depth: 0 };
  expect(await readEvents(workspaceId)).toMatchObject([
    { ...found, ...open, kind: 'value_found', verification: 'verified', workflowId: null },
    { ...found, ...open, kind: 'lookup_found_nothing', verification: null },
  ]);
});

test('splits more than 500 leads and records nothing for none', async () => {
  const workspaceId = await createWorkspace();
  const rowIds = Array.from({ length: 1201 }, () => randomUUID());
  const joined = { workspaceId, sheetId: randomUUID(), kind: 'lead_joined_list' } as const;

  await record({ ...joined, rowIds }, { ...joined, rowIds: [] });
  await record();

  const recorded = await readEvents(workspaceId);
  expect(recorded.map((event) => event.rowIds.length)).toEqual([500, 500, 201]);
  expect(recorded.flatMap((event) => event.rowIds)).toEqual(rowIds);
});

test('an event caused by a workflow is one step deeper than its cause', async () => {
  const workspaceId = await createWorkspace();
  const cause = { workflowId: randomUUID(), stepId: randomUUID(), depth: 2 };

  await record({
    workspaceId,
    sheetId: randomUUID(),
    rowIds: [randomUUID()],
    kind: 'lead_left_list',
    cause,
  });

  expect(await readEvents(workspaceId)).toMatchObject([{ ...cause, depth: 3 }]);
});

test('is undone with the change it belongs to', async () => {
  const workspaceId = await createWorkspace();
  const undo = new Error('Undo everything');

  await expect(
    database.transaction(async (transaction) => {
      await recordEvents(transaction, [
        { workspaceId, sheetId: randomUUID(), rowIds: [randomUUID()], kind: 'lead_joined_list' },
      ]);
      throw undo;
    }),
  ).rejects.toBe(undo);

  expect(await readEvents(workspaceId)).toEqual([]);
});
