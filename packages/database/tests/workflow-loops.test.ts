import { randomUUID } from 'node:crypto';
import type { RuleGroup, WorkflowStep } from '@swift-wing/shared';
import { eq, sql } from 'drizzle-orm';
import { expect, test } from 'vitest';
import { indexLeadChanges } from '../src/queries/index-changes.ts';
import { addLeadToList, removeLeadFromList } from '../src/queries/move-lead.ts';
import { createLeadList as createListOfLeads } from '../src/queries/live-lists.ts';
import { events, workflowBatches } from '../src/schema/index.ts';
import {
  createAutomation,
  define,
  deliverEvents,
  joinList,
  make,
  openSteps,
} from './automation-fixture.ts';
import { createLeadList, createWorkspace } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';
import { takeFirst } from './take-first.ts';

const database = await openTestDatabase();

async function createLive(workspaceId: string, operator: 'is' | 'is_not', listId: string) {
  const rules: RuleGroup = {
    kind: 'group',
    id: 'top',
    match: 'all',
    rules: [{ kind: 'rule', id: 'a', field: 'list', operator, values: [listId] }],
  };
  const requestId = randomUUID();
  await createListOfLeads(database, { workspaceId, requestId, name: 'Live', rules, isLive: true });
  return requestId;
}

async function indexAll() {
  while ((await indexLeadChanges(database)).hasMore) {
    await Promise.resolve();
  }
}

function startWhenJoining(workspaceId: string, sheetId: string, steps: WorkflowStep[]) {
  const definition = define({ type: 'lead_joins_list', sheetId }, steps);
  return createAutomation(database, { workspaceId, definition });
}

async function letRun(workflowIds: readonly string[], rounds: number) {
  for (let round = 0; round < rounds; round += 1) {
    await indexAll();
    await deliverEvents(database);
    for (const workflowId of workflowIds) {
      await openSteps(database, workflowId);
      await openSteps(database, workflowId);
      await openSteps(database, workflowId);
    }
  }
}

async function readDepths(workflowId: string) {
  const batches = await database
    .select({ depth: workflowBatches.depth, leadCount: workflowBatches.leadCount })
    .from(workflowBatches)
    .where(eq(workflowBatches.workflowId, workflowId))
    .orderBy(workflowBatches.id);
  return batches.filter(({ leadCount }) => leadCount > 0).map(({ depth }) => depth);
}

test('stops two workflows that feed each other through live lists', async () => {
  const workspaceId = await createWorkspace(database);
  const first = await createLeadList(database, { workspaceId, leads: [] });
  const second = await createLeadList(database, { workspaceId, leads: [] });
  const inFirst = await createLive(workspaceId, 'is', first.sheetId);
  const inSecond = await createLive(workspaceId, 'is', second.sheetId);
  const there = await startWhenJoining(workspaceId, inFirst, [
    make.addTo(second.sheetId),
    make.takeOut(first.sheetId),
  ]);
  const back = await startWhenJoining(workspaceId, inSecond, [
    make.addTo(first.sheetId),
    make.takeOut(second.sheetId),
  ]);
  const source = await createLeadList(database, { workspaceId, leads: [{ name: 'Ada Lovelace' }] });
  const feed = await startWhenJoining(workspaceId, source.sheetId, [make.addTo(first.sheetId)]);
  await joinList(database, source);

  await letRun([feed.workflowId, there.workflowId, back.workflowId], 12);

  expect(await readDepths(there.workflowId)).toEqual([1, 3]);
  expect(await readDepths(back.workflowId)).toEqual([2, 4]);
});

test('does not let a workflow start itself through a live list', async () => {
  const workspaceId = await createWorkspace(database);
  const target = await createLeadList(database, { workspaceId, leads: [] });
  const inTarget = await createLive(workspaceId, 'is', target.sheetId);
  const { workflowId } = await startWhenJoining(workspaceId, inTarget, [make.wait()]);
  const other = await startWhenJoining(workspaceId, inTarget, [make.wait()]);
  const source = await createLeadList(database, { workspaceId, leads: [{ name: 'Ada Lovelace' }] });
  await database.transaction((transaction) =>
    addLeadToList(transaction, {
      workspaceId,
      sheetId: source.sheetId,
      rowId: takeFirst(source.rowIds),
      targetSheetId: target.sheetId,
      cause: { workflowId, stepId: randomUUID(), depth: 1 },
    }),
  );

  await indexAll();
  await deliverEvents(database);

  expect(await readDepths(workflowId)).toEqual([]);
  expect(await readDepths(other.workflowId)).toEqual([2]);
});

test('starts anew for a lead that a person changes after a workflow did', async () => {
  const workspaceId = await createWorkspace(database);
  const target = await createLeadList(database, { workspaceId, leads: [] });
  const inTarget = await createLive(workspaceId, 'is', target.sheetId);
  const { workflowId } = await startWhenJoining(workspaceId, inTarget, [make.wait()]);
  const source = await createLeadList(database, { workspaceId, leads: [{ name: 'Ada Lovelace' }] });
  const move = {
    workspaceId,
    sheetId: source.sheetId,
    rowId: takeFirst(source.rowIds),
    targetSheetId: target.sheetId,
  };
  const cause = { workflowId: randomUUID(), stepId: randomUUID(), depth: 4 };
  await database.transaction(async (transaction) => {
    await addLeadToList(transaction, { ...move, cause });
    await removeLeadFromList(transaction, { ...move, cause });
  });
  await database.update(events).set({ occurredAt: sql`now() - interval '2 minutes'` });
  await indexAll();

  await database.transaction((transaction) => addLeadToList(transaction, move));
  await indexAll();
  await deliverEvents(database);

  expect(await readDepths(workflowId)).toEqual([0]);
});
