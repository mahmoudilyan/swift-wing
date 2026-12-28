import { randomUUID } from 'node:crypto';
import { createLeadList, hasLeadChanges, previewLeads } from '@swift-wing/database';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import {
  createListWorkers,
  createWorkspace,
  importList,
  listNames,
  openDatabase,
  readHistory,
  searchFor,
} from '../tests/open-lists.ts';
import { signalLeadIndex } from './client/list-signals.ts';

const database = await openDatabase();
const dataSource = { mode: 'off' as const };
let environment: TestWorkflowEnvironment;

beforeAll(async () => {
  environment = await TestWorkflowEnvironment.createLocal();
});

afterAll(async () => {
  await environment.teardown();
});

const rules = searchFor({
  kind: 'rule',
  id: 'a',
  field: 'job_title',
  operator: 'any_of',
  values: ['CEO'],
});

test('indexes leads after a signal, follows live lists, and ends when nothing is left', async () => {
  const workspaceId = await createWorkspace(database);
  const live = { workspaceId, requestId: randomUUID(), name: 'CEOs', rules, isLive: true };
  await createLeadList(database, live);
  const fields = ['name', 'job_title', 'company'] as const;
  const { runUntil, signalWithStart } = await createListWorkers(environment, {
    database,
    dataSource,
  });

  await runUntil(async () => {
    for (const name of ['Ada', 'Bob', 'Cleo']) {
      await importList(database, { workspaceId, fields, rows: [[name, 'CEO', 'Acme']] });
      expect(await signalLeadIndex(signalWithStart)).toBe(true);
    }
    await vi.waitFor(
      async () => {
        expect(await hasLeadChanges(database)).toBe(false);
        expect(await environment.client.workflow.getHandle('lead-index').describe()).toMatchObject({
          status: { name: 'COMPLETED' },
        });
      },
      { timeout: 20_000, interval: 100 },
    );
  });

  expect((await listNames(database, workspaceId, live.requestId)).toSorted()).toEqual([
    'Ada',
    'Bob',
    'Cleo',
  ]);
  expect(await previewLeads(database, { workspaceId, rules })).toMatchObject({ matchCount: 3 });
  expect(await readHistory(environment, 'lead-index')).not.toMatch(/Ada|Bob|Cleo|Acme/);
});
