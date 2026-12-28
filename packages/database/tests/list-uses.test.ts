import { randomUUID } from 'node:crypto';
import { expect, test } from 'vitest';
import { deleteAudience, deleteWorkflow, findListUses, saveWorkflow } from '../src/index.ts';
import { createAudience } from './audience-fixture.ts';
import { createAutomation, define, make } from './automation-fixture.ts';
import { createLeadList, createWorkspace } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';

const database = await openTestDatabase();

test('names what uses a list in its current version, and only in its own workspace', async () => {
  const workspaceId = await createWorkspace(database);
  const { sheetId } = await createLeadList(database, { workspaceId, leads: [] });
  const other = await createLeadList(database, { workspaceId, leads: [] });
  const list = { workspaceId, sheetId };
  expect(await findListUses(database, list)).toEqual({ audiences: [], workflows: [] });

  const { audienceId } = await createAudience(database, workspaceId, sheetId);
  await createAudience(database, workspaceId, other.sheetId);
  const start = { type: 'lead_joins_list', sheetId } as const;
  const starting = await createAutomation(database, {
    workspaceId,
    name: 'Starts here',
    definition: define(start, [make.addTo(sheetId), make.takeOut(sheetId)]),
  });
  const ending = await createAutomation(database, {
    workspaceId,
    name: 'Ends here',
    isOn: false,
    definition: define({ type: 'by_hand', sheetId: null }, [make.addTo(sheetId)]),
  });
  const used = await findListUses(database, list);
  expect(used.audiences).toHaveLength(1);
  expect(used.workflows).toEqual(['Ends here', 'Starts here']);
  expect(await findListUses(database, { sheetId, workspaceId: randomUUID() })).toEqual({
    audiences: [],
    workflows: [],
  });

  await deleteAudience(database, { workspaceId, audienceId, at: new Date() });
  await deleteWorkflow(database, starting);
  expect(await findListUses(database, list)).toEqual({ audiences: [], workflows: ['Ends here'] });

  const saved = await saveWorkflow(database, {
    ...ending,
    userId: 'user_1',
    baseVersion: 1,
    definition: define({ type: 'by_hand', sheetId: null }, [make.addTo(other.sheetId)]),
    findProblems: () => [],
  });
  expect(saved).toMatchObject({ status: 'saved' });
  expect(await findListUses(database, list)).toEqual({ audiences: [], workflows: [] });
});
