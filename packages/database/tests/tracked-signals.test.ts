import { randomUUID } from 'node:crypto';
import type { CreateTrackedSignal, SignalAction, WorkflowProblem } from '@swift-wing/shared';
import { eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  changeTrackedSignal,
  createTrackedSignal,
  deleteList,
  deleteSite,
  deleteTrackedSignal,
  deleteWorkflow,
  findWorkflow,
  listWorkflows,
  recordHit,
  saveWorkflow,
  switchTrackedSignal,
  switchWorkflow,
} from '../src/index.ts';
import { connections, sheets, trackedSignals, workflows } from '../src/schema/index.ts';
import { createAutomation, define, make } from './automation-fixture.ts';
import { connectHubspot } from './hubspot-fixture.ts';
import { createLeadList, createWorkspace } from './lead-list.ts';
import { waitForLockWaits } from './lock-waits.ts';
import { openTestDatabase } from './open-test-database.ts';
import { createSite } from './signal-fixture.ts';
import { takeFirst } from './take-first.ts';

const database = await openTestDatabase();
const findNoProblems = () => [];
const findOne = (): WorkflowProblem[] => [
  { stepId: null, field: 'signalId', message: 'Not possible.', blocks: 'save' },
];
const slack: SignalAction = { type: 'post_to_slack', channel: { id: 'C1', name: 'sales' } };

async function openPlace() {
  const workspaceId = await createWorkspace(database);
  const siteId = await createSite(database, workspaceId);
  const { sheetId } = await createLeadList(database, { workspaceId, leads: [] });
  const owner = { workspaceId, userId: 'user_1', findProblems: findNoProblems };
  const describe = (change: Partial<CreateTrackedSignal> = {}): CreateTrackedSignal => ({
    ...{ requestId: randomUUID(), name: 'Pricing', sheetId, restDays: 7, mostPerDay: 50 },
    settings: { kind: 'form_sent', siteId, pathContains: '' },
    ...{ monthlyLimitMicros: null, leaveOutCustomers: false, leaveOutSheetIds: [] },
    actions: [{ type: 'find_email' }, slack],
    ...change,
  });
  const create = async (change: Partial<CreateTrackedSignal> = {}) => {
    const signal = describe(change);
    const created = await createTrackedSignal(database, { ...owner, signal });
    return { ...created, signalId: signal.requestId, signal };
  };
  return { workspaceId, siteId, sheetId, owner, describe, create };
}

async function readSignal(signalId: string) {
  const signal = takeFirst(
    await database.select().from(trackedSignals).where(eq(trackedSignals.id, signalId)),
  );
  const { workflowId, workspaceId } = signal;
  const workflow =
    workflowId === null ? undefined : await findWorkflow(database, { workspaceId, workflowId });
  return { signal, workflow };
}

test('makes a signal and its workflow together, once for a repeated request', async () => {
  const { describe, owner } = await openPlace();
  const signal = describe();
  const created = await Promise.all(
    Array.from({ length: 5 }, () => createTrackedSignal(database, { ...owner, signal })),
  );

  expect(new Set(created.map((result) => JSON.stringify(result))).size).toBe(1);
  expect(await database.$count(workflows, eq(workflows.workspaceId, owner.workspaceId))).toBe(1);
  const found = await readSignal(signal.requestId);
  expect(found.signal.enabledSince).toBeInstanceOf(Date);
  expect(found.workflow).toMatchObject({
    name: 'Pricing',
    definition: {
      start: { type: 'signal_happens', signalId: signal.requestId },
      steps: [{ type: 'find', output: 'work_email' }, { type: 'post_to_slack' }],
    },
  });
  expect(found.workflow?.enabled).toBe(true);
});

test('its workflow is listed with the name of the signal', async () => {
  const { create, owner } = await openPlace();
  const { signalId } = await create();
  const listStarts = async () => {
    const { workflows: shown } = await listWorkflows(database, {
      ...{ workspaceId: owner.workspaceId, search: '', states: [] },
      ...{ limit: 10, offset: 0, at: new Date() },
    });
    return shown.map(({ startsWhen }) => startsWhen);
  };
  expect(await listStarts()).toEqual(['Pricing comes in']);

  await deleteTrackedSignal(database, { workspaceId: owner.workspaceId, signalId });
  expect(await listStarts()).toEqual(['A deleted signal comes in']);
});

test('a signal that only watches has no workflow', async () => {
  const { create } = await openPlace();
  const { signalId } = await create({ actions: [] });

  expect((await readSignal(signalId)).signal).toMatchObject({ workflowId: null, actions: [] });
});

test('refuses what is not there or belongs to somebody else, and saves nothing', async () => {
  const own = await openPlace();
  const other = await openPlace();
  const { workspaceId } = own;
  const byHand = await createAutomation(database, {
    workspaceId,
    definition: define({ type: 'by_hand', sheetId: null }, [make.wait()]),
  });
  const foreign = await createAutomation(database, {
    workspaceId: other.workspaceId,
    definition: define({ type: 'signal_happens', sheetId: null, signalId: null }, [make.wait()]),
  });
  const start = ({ workflowId }: { workflowId: string }): Partial<CreateTrackedSignal> => ({
    actions: [{ type: 'start_workflow', workflowId }],
  });
  const settings = { kind: 'form_sent' as const, siteId: other.siteId, pathContains: '' };
  const statusOf = async (change: Partial<CreateTrackedSignal>) =>
    (await own.create(change)).status;

  expect(await statusOf({ settings })).toBe('site_missing');
  expect(await statusOf({ sheetId: other.sheetId })).toBe('list_missing');
  expect(await statusOf({ leaveOutSheetIds: [other.sheetId] })).toBe('left_out_list_missing');
  expect(await statusOf(start(byHand))).toBe('workflow_missing');
  expect(await statusOf(start(foreign))).toBe('workflow_missing');
  const rules = { kind: 'group' as const, id: 'top', match: 'all' as const, rules: [] };
  await database
    .update(sheets)
    .set({ isLive: true, source: 'leads', rules })
    .where(eq(sheets.id, own.sheetId));
  expect(await statusOf({})).toBe('live_list');
  expect(
    await createTrackedSignal(database, {
      ...own.owner,
      findProblems: findOne,
      signal: own.describe({ sheetId: own.sheetId }),
    }),
  ).toMatchObject({ status: 'live_list' });
  expect(await database.$count(trackedSignals, eq(trackedSignals.workspaceId, workspaceId))).toBe(
    0,
  );
});

test('leaves out customers only once HubSpot may be read, and keeps that choice later', async () => {
  const { create, owner } = await openPlace();
  const { workspaceId } = owner;
  const chosen = { leaveOutCustomers: true, actions: [] };
  expect((await create(chosen)).status).toBe('hubspot_not_ready');
  const connectionId = await connectHubspot(database, workspaceId, ['oauth']);
  expect((await create(chosen)).status).toBe('hubspot_not_ready');
  const plain = await create({ actions: [] });
  const save = async ({ signalId, signal }: Pick<typeof plain, 'signal' | 'signalId'>) =>
    (
      await changeTrackedSignal(database, {
        ...{ ...owner, signalId },
        signal: { ...signal, leaveOutCustomers: true, monthlyLimitMicros: null },
      })
    ).status;
  expect(await save(plain)).toBe('hubspot_not_ready');

  await database.delete(connections).where(eq(connections.id, connectionId));
  const renewedId = await connectHubspot(database, workspaceId);
  expect(await save(plain)).toBe('saved');
  expect((await create(chosen)).status).toBe('created');
  await database.delete(connections).where(eq(connections.id, renewedId));
  expect(await save(plain)).toBe('saved');
  expect((await readSignal(plain.signalId)).signal).toMatchObject({ leaveOutCustomers: true });
});

test('keeps neither the signal nor its workflow when the workflow has a problem', async () => {
  const { describe, owner } = await openPlace();
  const signal = describe();

  expect(
    await createTrackedSignal(database, { ...owner, findProblems: findOne, signal }),
  ).toMatchObject({ status: 'problems', problems: [{ message: 'Not possible.' }] });
  expect(await database.$count(trackedSignals, eq(trackedSignals.id, signal.requestId))).toBe(0);
  expect(await database.$count(workflows, eq(workflows.workspaceId, owner.workspaceId))).toBe(0);
});

test('does not take the request of another workspace', async () => {
  const own = await openPlace();
  const other = await openPlace();
  const { signal, signalId } = await own.create();

  const signalOfOther = other.describe({ requestId: signal.requestId });
  expect(await createTrackedSignal(database, { ...other.owner, signal: signalOfOther })).toEqual({
    status: 'other_workspace',
  });
  const reference = { workspaceId: other.workspaceId, signalId };
  expect(await deleteTrackedSignal(database, reference)).toBe(false);
  expect(
    await switchTrackedSignal(database, {
      ...reference,
      enabled: false,
      findProblems: findNoProblems,
    }),
  ).toEqual({ status: 'not_found' });
  expect(
    await changeTrackedSignal(database, { ...other.owner, signalId, signal: other.describe() }),
  ).toEqual({ status: 'not_found' });
});

test('changes the workflow with the actions and keeps the steps that stay', async () => {
  const { create, owner } = await openPlace();
  const { signal, signalId } = await create();
  const before = await readSignal(signalId);
  const change = async (part: Partial<CreateTrackedSignal>) => {
    expect(
      await changeTrackedSignal(database, { ...owner, signalId, signal: { ...signal, ...part } }),
    ).toEqual({ status: 'saved' });
    return readSignal(signalId);
  };

  const changed = await change({ name: 'Forms', actions: [slack, { type: 'send_to_hubspot' }] });
  expect(changed.workflow).toMatchObject({ name: 'Forms', version: 2 });
  expect(changed.workflow?.definition.steps[0]?.id).toBe(before.workflow?.definition.steps[1]?.id);
  expect(changed.signal.enabledSince).toEqual(before.signal.enabledSince);

  const watching = await change({ actions: [] });
  expect(watching.signal.workflowId).toBe(before.signal.workflowId);
  expect(watching.workflow?.enabled).toBe(false);
  const again = await change({ actions: [slack] });
  expect(again.workflow?.enabled).toBe(true);
});

test('counts from now when what it watches changes, and keeps its kind', async () => {
  const { create, owner, siteId, sheetId } = await openPlace();
  const { signal, signalId } = await create();
  const before = await readSignal(signalId);
  const settings = { kind: 'form_sent' as const, siteId, pathContains: '/demo' };
  await changeTrackedSignal(database, { ...owner, signalId, signal: { ...signal, settings } });
  const after = await readSignal(signalId);

  expect(after.signal.enabledSince?.getTime()).toBeGreaterThan(
    before.signal.enabledSince?.getTime() ?? 0,
  );
  const tools = {
    ...{ kind: 'technology_changed' as const, change: 'any' as const, sheetId },
    technologies: ['zid' as const],
  };
  expect(
    await changeTrackedSignal(database, {
      ...{ ...owner, signalId },
      signal: { ...signal, settings: tools },
    }),
  ).toEqual({ status: 'other_kind' });
});

test('keeps the limit of credits a month that was chosen', async () => {
  const { create, owner, sheetId } = await openPlace();
  const { signal, signalId } = await create({
    ...{ monthlyLimitMicros: 40_000, actions: [] },
    settings: { kind: 'job_posted', sheetId, words: ['Buyer'], lookIn: 'title' },
  });
  const before = await readSignal(signalId);
  expect(before.signal).toMatchObject({
    kind: 'job_posted',
    siteId: null,
    monthlyLimitMicros: 40_000,
  });

  await changeTrackedSignal(database, {
    ...{ ...owner, signalId },
    signal: { ...signal, monthlyLimitMicros: 250_000 },
  });

  const after = await readSignal(signalId);
  expect(after.signal).toMatchObject({
    monthlyLimitMicros: 250_000,
    enabledSince: before.signal.enabledSince,
  });
});

test('lets go of its actions when somebody edits the workflow by hand', async () => {
  const { create, owner, workspaceId } = await openPlace();
  const { signal, signalId } = await create();
  const { signal: made, workflow } = await readSignal(signalId);
  const workflowId = made.workflowId ?? '';
  const save = (steps: ReturnType<typeof make.wait>[]) =>
    saveWorkflow(database, {
      ...{ workspaceId, workflowId, userId: 'user_1', baseVersion: 1 },
      findProblems: findNoProblems,
      definition: define({ type: 'signal_happens', sheetId: null, signalId }, steps),
    });
  if (workflow === undefined) {
    throw new Error('The signal has no workflow');
  }
  await saveWorkflow(database, {
    ...{ workspaceId, workflowId, userId: 'user_1', baseVersion: 1 },
    findProblems: findNoProblems,
    definition: workflow.definition,
  });
  expect((await readSignal(signalId)).signal.detachedAt).toBeNull();

  await save([make.wait()]);
  await changeTrackedSignal(database, {
    ...{ ...owner, signalId },
    signal: { ...signal, name: 'Other', actions: [] },
  });

  const after = await readSignal(signalId);
  expect(after.signal).toMatchObject({ name: 'Other', actions: signal.actions, workflowId });
  expect(after.signal.detachedAt).toBeInstanceOf(Date);
  expect(after.workflow).toMatchObject({ name: 'Pricing', version: 2 });
  expect(after.workflow?.enabled).toBe(true);
});

test('turns its workflow off and on with the signal, and off for good when it is deleted', async () => {
  const { create, workspaceId } = await openPlace();
  const { signalId } = await create();
  const reference = { workspaceId, signalId };
  const turn = (enabled: boolean, findProblems: () => WorkflowProblem[] = findNoProblems) =>
    switchTrackedSignal(database, { ...reference, enabled, findProblems });

  expect(await turn(false)).toEqual({ status: 'switched', enabled: false });
  expect(await readSignal(signalId)).toMatchObject({
    signal: { enabledSince: null },
    workflow: { enabled: false },
  });
  expect(await turn(true, findOne)).toMatchObject({ status: 'problems' });
  expect((await readSignal(signalId)).signal.enabledSince).toBeNull();
  expect(await turn(true)).toEqual({ status: 'switched', enabled: true });
  expect(await readSignal(signalId)).toMatchObject({
    signal: { disabledAt: null },
    workflow: { enabled: true },
  });

  expect(await deleteTrackedSignal(database, reference)).toBe(true);
  expect(await deleteTrackedSignal(database, reference)).toBe(false);
  expect((await readSignal(signalId)).workflow?.enabled).toBe(false);
  expect(await turn(true)).toEqual({ status: 'not_found' });
});

test('is not switched on without its website or its list', async () => {
  const { create, sheetId, siteId, workspaceId } = await openPlace();
  const { signalId } = await create();
  const enable = { workspaceId, signalId, enabled: true, findProblems: findNoProblems };
  await deleteSite(database, { workspaceId, siteId, at: new Date() });
  expect((await readSignal(signalId)).signal.enabledSince).toBeNull();
  expect(await switchTrackedSignal(database, enable)).toEqual({ status: 'site_missing' });

  const other = await openPlace();
  const made = await other.create();
  const reference = { workspaceId: other.workspaceId, signalId: made.signalId };
  await switchTrackedSignal(database, { ...enable, ...reference, enabled: false });
  await deleteList(database, { workspaceId: other.workspaceId, sheetId: other.sheetId });
  expect(await switchTrackedSignal(database, { ...enable, ...reference })).toEqual({
    status: 'list_missing',
  });
  expect(sheetId).not.toBe(other.sheetId);
});

test('a deleted website turns off its signals together with their workflows', async () => {
  const { create, siteId, workspaceId } = await openPlace();
  const { signalId } = await create();
  await create({ actions: [] });

  await deleteSite(database, { workspaceId, siteId, at: new Date() });
  const { signal, workflow } = await readSignal(signalId);
  expect(signal.enabledSince).toBeNull();
  expect(signal.disabledAt).toBeInstanceOf(Date);
  expect(workflow?.enabled).toBe(false);
});

test('only watches once its workflow is deleted by hand', async () => {
  const { create, workspaceId } = await openPlace();
  const { signalId } = await create();
  const { signal } = await readSignal(signalId);
  await deleteWorkflow(database, { workspaceId, workflowId: signal.workflowId ?? '' });

  expect((await readSignal(signalId)).signal).toMatchObject({ workflowId: null, actions: [] });
});

test('a hit, a change by hand and a deletion never block each other', async () => {
  const { create, owner, workspaceId } = await openPlace();
  const { signal, signalId } = await create({ restDays: 0, mostPerDay: 1000 });
  const { signal: made, workflow } = await readSignal(signalId);
  const workflowId = made.workflowId ?? '';
  const at = new Date(Date.now() + 60_000);
  const record = (index: number) =>
    database.transaction((transaction) =>
      recordHit(transaction, {
        ...{ workspaceId, signalId, at, happenedAt: at, source: 'form' },
        dedupeKey: String(index),
        facts: { kind: 'form_sent', path: '/' },
        company: { domain: `noor${String(index)}.example`, name: '' },
        person: { name: null, email: `sara@noor${String(index)}.example` },
      }),
    );
  const definition = workflow?.definition ?? define({ type: 'by_hand', sheetId: null }, []);
  const work = Array.from({ length: 12 }, (_, index) => [
    record(index),
    changeTrackedSignal(database, {
      ...{ ...owner, signalId },
      signal: { ...signal, name: `Name ${String(index)}` },
    }),
    switchWorkflow(database, {
      ...{ workspaceId, workflowId, findProblems: findNoProblems },
      enabled: index % 2 === 0,
    }),
    saveWorkflow(database, {
      ...{ workspaceId, workflowId, userId: 'user_1', findProblems: findNoProblems },
      ...{ baseVersion: 1, definition },
    }),
    switchTrackedSignal(database, {
      ...{ workspaceId, signalId, findProblems: findNoProblems },
      enabled: index % 3 !== 0,
    }),
  ]).flat();
  const results = await Promise.allSettled(work);

  expect(results.filter(({ status }) => status === 'rejected')).toEqual([]);
});

test('a website cannot be deleted under a signal that is being made', async () => {
  const { create, siteId, workspaceId } = await openPlace();
  const { deletion, signalId } = await database.transaction(async (transaction) => {
    await transaction
      .select()
      .from(sheets)
      .where(eq(sheets.workspaceId, workspaceId))
      .for('update');
    const making = create();
    await waitForLockWaits(database, 1);
    const removing = deleteSite(database, { workspaceId, siteId, at: new Date() });
    await waitForLockWaits(database, 2);
    return { deletion: removing, signalId: making };
  });

  expect(await deletion).toBe(true);
  expect((await readSignal((await signalId).signalId)).signal.enabledSince).toBeNull();
});
