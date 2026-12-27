import { randomUUID } from 'node:crypto';
import type { LeafStep } from '@swift-wing/shared';
import { eq } from 'drizzle-orm';
import { beforeAll, expect, test } from 'vitest';
import {
  addToDoNotContact,
  claimDataSource,
  claimDigest,
  claimSend,
  closeDigest,
  failDigest,
  failStep,
  listOverdueDigests,
  saveDigest,
  saveSend,
  saveWorkflow,
} from '../src/index.ts';
import type { SendAnswer } from '../src/index.ts';
import {
  connections,
  dataSource,
  notices,
  sheets,
  workflowSends,
  workspaces,
} from '../src/schema/index.ts';
import {
  countByStatus,
  createAutomation,
  define,
  deliverEvents,
  everyPlatform,
  joinList,
  listEnrollments,
  listResults,
  make,
  openSteps,
} from './automation-fixture.ts';
import { newConnection } from './audience-fixture.ts';
import { createLeadList, createWorkspace } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';
import { takeFirst } from './take-first.ts';

const database = await openTestDatabase();
const minuteMs = 60_000;
const sent: SendAnswer = { status: 'sent', verdict: { kind: 'pass', outcome: 'sent' } };

beforeAll(async () => {
  await claimDataSource(database, { mode: 'live', at: new Date() });
});

async function start(steps: LeafStep[], { leads = 1, isConnected = true } = {}) {
  const workspaceId = await createWorkspace(database);
  if (isConnected) {
    for (const platform of ['hubspot', 'slack'] as const) {
      await database
        .insert(connections)
        .values({ ...newConnection(workspaceId), platform, externalAccountId: randomUUID() });
    }
  }
  const list = await createLeadList(database, {
    workspaceId,
    leads: Array.from({ length: leads }, (_, index) => ({
      name: `Lead ${String(index)}`,
      company: `Company ${String(index)}`,
      work_email: `lead${String(index)}@company.example`,
    })),
  });
  const definition = define({ type: 'lead_joins_list', sheetId: list.sheetId }, steps);
  const workflow = await createAutomation(database, { workspaceId, definition });
  await joinList(database, list);
  await deliverEvents(database);
  const opened = await openSteps(database, workflow.workflowId);
  return { ...workflow, list, opened, first: takeFirst(opened) };
}

async function startSend(steps: LeafStep[], options?: Parameters<typeof start>[1]) {
  const started = await start(steps, options);
  const { first } = started;
  if (first.kind !== 'send') {
    throw new Error(`The step does not send: ${first.kind}`);
  }
  return { ...started, stepResultId: first.stepResultId };
}

async function startDigest(leads: number, steps: LeafStep[] = [make.slack('group')]) {
  const started = await start(steps, { leads });
  const { first } = started;
  if (first.kind !== 'wait' || first.digestId === undefined) {
    throw new Error('The step gathers nothing');
  }
  return { ...started, digestId: first.digestId };
}

function claim(stepResultId: string, options: { canSign?: boolean } = {}) {
  return claimSend(database, {
    stepResultId,
    at: new Date(),
    platformsSetUp: everyPlatform,
    canSign: true,
    ...options,
  });
}

async function claimToSend(stepResultId: string) {
  const claimed = await claim(stepResultId);
  if (claimed.kind !== 'send') {
    throw new Error('There is nothing to send');
  }
  return claimed;
}

function save(stepResultId: string, sendId: string, answer: SendAnswer) {
  return saveSend(database, { stepResultId, sendId, answer, at: new Date() });
}

test('claims a send with everything it needs, and saves the answer with the step', async () => {
  const { list, stepResultId, workflowId, workspaceId } = await startSend([make.webhook()]);

  const claimed = await claimToSend(stepResultId);
  await save(stepResultId, claimed.sendId, { ...sent, httpStatus: 204 });

  expect(claimed).toMatchObject({
    workspaceId,
    step: { type: 'call_webhook' },
    workflow: { id: workflowId, name: 'New leads' },
    list: { id: list.sheetId, name: 'Leads' },
    lead: { rowId: list.rowIds[0], facts: { fields: { company: 'Company 0' } } },
  });
  expect(await listResults(database, workflowId)).toMatchObject([{ outcome: 'sent' }]);
  expect(await claim(stepResultId)).toEqual({ kind: 'done' });
});

test('sends a contact again under the same ID after a crash, but never a message', async () => {
  const contact = await startSend([make.hubspot()]);
  const message = await startSend([make.slack()]);
  const before = await claimToSend(contact.stepResultId);
  await claimToSend(message.stepResultId);

  const again = await claimToSend(contact.stepResultId);
  const refused = await claim(message.stepResultId);

  expect(again.sendId).toBe(before.sendId);
  expect(refused).toEqual({ kind: 'done' });
  expect(await listResults(database, message.workflowId)).toMatchObject([
    { status: 'failed', failureCode: 'maybe_posted' },
  ]);
  const sends = await database
    .select()
    .from(workflowSends)
    .where(eq(workflowSends.stepResultId, message.stepResultId));
  expect(sends).toMatchObject([{ status: 'unknown' }]);
});

test('says that a message may be posted, even when Slack signed out after the crash', async () => {
  const { stepResultId, workflowId, workspaceId } = await startSend([make.slack()]);
  const group = await startDigest(2);
  const at = new Date(Date.now() + 5 * minuteMs);
  const claimGroup = () =>
    claimDigest(database, { digestId: group.digestId, at, platformsSetUp: everyPlatform });
  await claimToSend(stepResultId);
  await closeDigest(database, { digestId: group.digestId, at });
  expect((await claimGroup()).kind).toBe('send');
  for (const owner of [workspaceId, group.workspaceId]) {
    await database.delete(connections).where(eq(connections.workspaceId, owner));
  }

  await claim(stepResultId);
  await claimGroup();

  for (const { failureCode } of [
    ...(await listResults(database, workflowId)),
    ...(await listResults(database, group.workflowId)),
  ]) {
    expect(failureCode).toBe('maybe_posted');
  }
});

test('sends a message again that certainly was not posted, until time runs out', async () => {
  const { stepResultId, workflowId } = await startSend([make.slack()]);
  const first = await claimToSend(stepResultId);
  await save(stepResultId, first.sendId, { status: 'not_sent', httpStatus: 429 });

  const second = await claimToSend(stepResultId);
  await save(stepResultId, second.sendId, { status: 'not_sent' });
  await failStep(database, { stepResultId, at: new Date() });
  await failStep(database, { stepResultId, at: new Date() });

  expect(second.sendId).toBe(first.sendId);
  expect(await listResults(database, workflowId)).toMatchObject([{ failureCode: 'no_answer' }]);
});

test('sends nothing without an account or a key, or while the platform is not set up', async () => {
  const contact = await startSend([make.hubspot()], { isConnected: false });
  const hook = await startSend([make.webhook()]);
  const digest = await start([make.slack('group')], { isConnected: false });

  await claim(contact.stepResultId);
  await claim(hook.stepResultId, { canSign: false });

  const codes = [];
  for (const { workflowId } of [contact, hook, digest]) {
    codes.push(...(await listResults(database, workflowId)).map((result) => result.failureCode));
  }
  expect(codes).toEqual(['not_connected', 'not_set_up', 'not_connected']);
  expect(
    await database
      .select()
      .from(workflowSends)
      .where(eq(workflowSends.stepResultId, contact.stepResultId)),
  ).toEqual([]);
});

test('holds back sample data and people who may not be contacted at the last moment', async () => {
  const person = await startSend([make.webhook()]);
  const sample = await startSend([make.webhook()]);
  await addToDoNotContact(database, {
    workspaceId: person.workspaceId,
    leadKeys: [{ kind: 'email', key: 'lead0@company.example' }],
  });
  await claim(person.stepResultId);
  await database.update(dataSource).set({ dataKind: 'sample' });
  await claim(sample.stepResultId);
  await database.update(dataSource).set({ dataKind: 'live' });

  expect(await listResults(database, person.workflowId)).toMatchObject([
    { outcome: 'do_not_contact' },
  ]);
  expect(await listResults(database, sample.workflowId)).toMatchObject([{ outcome: 'sample' }]);
});

test('sends nothing more for a workspace that was deleted while a send is repeated', async () => {
  const lead = await startSend([make.webhook()]);
  const { sendId } = await claimToSend(lead.stepResultId);
  await save(lead.stepResultId, sendId, { status: 'not_sent' });
  const group = await startDigest(2);
  for (const { workspaceId } of [lead, group]) {
    await database
      .update(workspaces)
      .set({ deletedAt: new Date() })
      .where(eq(workspaces.id, workspaceId));
  }

  expect(await claim(lead.stepResultId)).toEqual({ kind: 'done' });
  await openSteps(database, lead.workflowId);
  expect(await listEnrollments(database, lead.workflowId)).toMatchObject([{ status: 'cancelled' }]);
  const at = new Date(Date.now() + 6 * 60_000);
  await closeDigest(database, { digestId: group.digestId, at });
  const claimed = await claimDigest(database, {
    digestId: group.digestId,
    at,
    platformsSetUp: everyPlatform,
  });
  expect(claimed.kind).toBe('done');
});

test('tells the workspace once a day about a workflow that fails', async () => {
  const { opened, workflowId, workspaceId } = await startSend([make.webhook()], { leads: 3 });
  for (const step of opened) {
    if (step.kind === 'send') {
      const { sendId } = await claimToSend(step.stepResultId);
      await save(step.stepResultId, sendId, {
        status: 'refused',
        httpStatus: 400,
        verdict: { kind: 'fail', code: 'address_refused', detail: { httpStatus: 400 } },
      });
    }
  }

  const saved = await database.select().from(notices).where(eq(notices.workspaceId, workspaceId));
  expect(saved).toHaveLength(1);
  expect(saved[0]).toMatchObject({ kind: 'failure', subject: 'Leads stopped in New leads' });
  expect(JSON.stringify(saved)).not.toMatch(/Company 0|lead0/);
  expect(countByStatus(await listEnrollments(database, workflowId))).toEqual({ stopped: 3 });
});

test('gathers 41 leads into one message, and lets them go on together', async () => {
  const { digestId, opened, workflowId } = await startDigest(41, [
    make.slack('group'),
    make.wait(),
  ]);
  const now = Date.now();
  const digestIds = opened.map((step) => (step.kind === 'wait' ? step.digestId : undefined));
  expect(new Set(digestIds)).toEqual(new Set([digestId]));

  expect(await closeDigest(database, { digestId, at: new Date(now) })).toMatchObject({
    kind: 'gather',
  });
  const at = new Date(now + 5 * minuteMs);
  expect(await closeDigest(database, { digestId, at })).toEqual({ kind: 'post' });
  const claimed = await claimDigest(database, { digestId, at, platformsSetUp: everyPlatform });
  if (claimed.kind !== 'send') {
    throw new Error('There is nothing to post');
  }
  const freed = await saveDigest(database, { digestId, sendId: claimed.sendId, answer: sent, at });

  expect(claimed.leads).toHaveLength(41);
  expect(freed).toHaveLength(41);
  expect(await closeDigest(database, { digestId, at })).toEqual({ kind: 'ended' });
  const steps = await openSteps(database, workflowId, { at });
  expect(steps.map(({ kind }) => kind)).toEqual(Array.from({ length: 41 }, () => 'wait'));
});

test('posts a group at the latest after an hour, and leads after that wait for the next', async () => {
  const { digestId, list, workflowId } = await startDigest(1);
  const hour = new Date(Date.now() + 60 * minuteMs);
  expect(await closeDigest(database, { digestId, at: hour })).toEqual({ kind: 'post' });
  const overdue = new Date(Date.now() + 70 * minuteMs);
  expect(await listOverdueDigests(database, { at: overdue, limit: 100 })).toContain(digestId);

  const other = await createLeadList(database, {
    workspaceId: list.workspaceId,
    leads: [{ name: 'Late' }],
  });
  expect(other.rowIds).toHaveLength(1);
  const claimed = await claimDigest(database, {
    digestId,
    at: hour,
    platformsSetUp: everyPlatform,
  });
  expect(claimed.kind).toBe('send');
  const crashed = await claimDigest(database, {
    digestId,
    at: hour,
    platformsSetUp: everyPlatform,
  });

  expect(crashed).toMatchObject({ kind: 'done' });
  expect(await listResults(database, workflowId)).toMatchObject([{ failureCode: 'maybe_posted' }]);
});

test('leaves out of a group who was deleted or may not be contacted', async () => {
  const { digestId, list, workflowId, workspaceId } = await startDigest(3);
  await list.remove(0);
  await addToDoNotContact(database, {
    workspaceId,
    leadKeys: [{ kind: 'email', key: 'lead1@company.example' }],
  });
  const at = new Date(Date.now() + 5 * minuteMs);
  await closeDigest(database, { digestId, at });

  const claimed = await claimDigest(database, { digestId, at, platformsSetUp: everyPlatform });
  const freed = await failDigest(database, { digestId, at });

  expect(claimed).toMatchObject({ kind: 'send', leads: [{ rowId: list.rowIds[2] }] });
  expect(freed).toHaveLength(1);
  expect(countByStatus(await listEnrollments(database, workflowId))).toEqual({
    cancelled: 1,
    finished: 1,
    stopped: 1,
  });
});

test('posts nobody of a list that was deleted while the group was gathered', async () => {
  const { digestId, list, workflowId } = await startDigest(2);
  await database.update(sheets).set({ deletedAt: new Date() }).where(eq(sheets.id, list.sheetId));
  const at = new Date(Date.now() + 5 * minuteMs);
  await closeDigest(database, { digestId, at });

  const claimed = await claimDigest(database, { digestId, at, platformsSetUp: everyPlatform });

  expect(claimed.kind).toBe('done');
  expect(countByStatus(await listEnrollments(database, workflowId))).toEqual({ cancelled: 2 });
});

test('a step that was removed meanwhile leaves no failure nobody can reach', async () => {
  const single = await startSend([make.slack()]);
  const group = await startDigest(2);
  for (const { list, workflowId, workspaceId } of [single, group]) {
    const definition = define({ type: 'lead_joins_list', sheetId: list.sheetId }, [make.wait()]);
    await saveWorkflow(database, {
      workspaceId,
      workflowId,
      userId: 'user_1',
      baseVersion: 1,
      definition,
      findProblems: () => [],
    });
  }
  const at = new Date(Date.now() + 5 * minuteMs);
  await failStep(database, { stepResultId: single.stepResultId, at });
  await closeDigest(database, { digestId: group.digestId, at });
  await failDigest(database, { digestId: group.digestId, at });

  for (const { workflowId, workspaceId } of [single, group]) {
    const [enrollment] = await listEnrollments(database, workflowId);
    expect(enrollment?.status).toBe('cancelled');
    expect(await listResults(database, workflowId)).toContainEqual(
      expect.objectContaining({ status: 'failed', failureCode: 'no_answer' }),
    );
    const told = await database.select().from(notices).where(eq(notices.workspaceId, workspaceId));
    expect(told).toEqual([]);
  }
});
