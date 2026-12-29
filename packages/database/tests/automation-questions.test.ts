import type { LeadField, WorkflowStep } from '@swift-wing/shared';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { beforeAll, expect, test } from 'vitest';
import {
  claimDataSource,
  claimSend,
  createWorkflowTest,
  failStep,
  findWorkflowTest,
  moveWorkflowTest,
  saveHubspotAnswer,
} from '../src/index.ts';
import { connections, dataSource } from '../src/schema/index.ts';
import {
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
import { connectHubspot } from './hubspot-fixture.ts';
import { createLeadList, createWorkspace } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';
import { takeFirst } from './take-first.ts';

const database = await openTestDatabase();
const at = new Date();
const isKnown = () =>
  make.rule({
    field: { kind: 'hubspot' },
    operator: 'is',
    value: { kind: 'state', state: 'known' },
  });
const ada = { name: 'Ada Okafor', company: 'Kestrel', work_email: 'Ada@Kestrel.example' };

const fields = ['name', 'company', 'work_email', 'company_domain'] as const;

type Lead = Partial<Record<LeadField, string>>;
type Options = { lead?: Lead; scopes?: string[] | null; steps?: WorkflowStep[] };

beforeAll(async () => {
  await claimDataSource(database, { mode: 'live', at });
});

async function openList({ lead = ada, scopes }: Options) {
  const workspaceId = await createWorkspace(database);
  const connectionId = scopes === null ? null : await connectHubspot(database, workspaceId, scopes);
  const list = await createLeadList(database, { workspaceId, fields, leads: [lead] });
  return { workspaceId, connectionId, list };
}

async function startAsking({
  steps = [make.ifElse([isKnown()], [], [make.webhook()])],
  ...options
}: Options = {}) {
  const { list, ...place } = await openList(options);
  const definition = define({ type: 'lead_joins_list', sheetId: list.sheetId }, steps);
  const { workspaceId } = place;
  const { workflowId } = await createAutomation(database, { workspaceId, definition });
  await joinList(database, list);
  await deliverEvents(database);
  const opened = takeFirst(await openSteps(database, workflowId));
  if (opened.kind !== 'send') {
    throw new Error(`Nothing is asked: ${opened.kind}`);
  }
  const { stepResultId } = opened;
  return {
    ...{ ...place, stepResultId, workflowId },
    claim: () =>
      claimSend(database, { stepResultId, at, platformsSetUp: everyPlatform, canSign: true }),
    answer: (isInHubspot: boolean) =>
      saveHubspotAnswer(database, { stepResultId, isInHubspot, at }),
    readResults: () => listResults(database, workflowId),
    readStatuses: async () =>
      (await listEnrollments(database, workflowId)).map(({ status }) => status),
  };
}

test('a condition about HubSpot waits for the answer, and the lead takes its branch', async () => {
  const asking = await startAsking();
  const { connectionId, workspaceId } = asking;

  expect(await asking.claim()).toEqual({
    ...{ kind: 'ask', workspaceId, connectionId },
    keys: { email: 'ada@kestrel.example', domain: null },
  });
  expect(await asking.readResults()).toMatchObject([{ status: 'open' }]);

  await asking.answer(false);
  await asking.answer(true);

  expect(await asking.readResults()).toMatchObject([
    { status: 'passed', outcome: 'decided', branch: 'no' },
  ]);
  expect(await asking.readStatuses()).toEqual(['active']);
  expect(await asking.claim()).toEqual({ kind: 'done' });
});

test('a lead without a real email is asked for by its website address', async () => {
  const { claim } = await startAsking({
    lead: { work_email: 'unknown', company_domain: 'https://www.Kestrel.example/about' },
  });
  expect(await claim()).toMatchObject({ keys: { email: null, domain: 'kestrel.example' } });
});

test.each([
  ['not_connected', null],
  ['needs_sign_in', ['oauth']],
] as const)('stops the lead when HubSpot is %s', async (code, scopes) => {
  const asking = await startAsking({ scopes: scopes && [...scopes] });
  expect(await asking.claim()).toEqual({ kind: 'done' });
  expect(await asking.readResults()).toMatchObject([{ status: 'failed', failureCode: code }]);
  expect(await asking.readStatuses()).toEqual(['stopped']);
});

test('stops the lead when HubSpot did not answer for a day', async () => {
  const asking = await startAsking();
  await failStep(database, { stepResultId: asking.stepResultId, at });
  expect(await asking.readResults()).toMatchObject([
    { status: 'failed', failureCode: 'no_answer', branch: null },
  ]);
});

async function withSampleData(work: () => Promise<void>) {
  await database.update(dataSource).set({ dataKind: 'sample' });
  await work().finally(() => database.update(dataSource).set({ dataKind: 'live' }));
}

test('sample data is never asked for, and is not in HubSpot', async () => {
  const asking = await startAsking();
  await withSampleData(async () => {
    expect(await asking.claim()).toEqual({ kind: 'done' });
  });
  expect(await asking.readResults()).toMatchObject([{ status: 'passed', branch: 'no' }]);
});

async function openTest(options: Options = {}) {
  const { list, ...place } = await openList(options);
  const { workspaceId } = place;
  const again = make.ifElse([isKnown()]);
  const step = make.ifElse([isKnown()], [make.webhook(), again]);
  const created = await createWorkflowTest(database, {
    ...{ workspaceId, userId: 'user_1', requestId: randomUUID(), workflowId: null },
    definition: define({ type: 'lead_joins_list', sheetId: list.sheetId }, [step]),
    ...{ sheetId: list.sheetId, rowId: takeFirst(list.rowIds) },
  });
  if (created.status !== 'created') {
    throw new Error(created.status);
  }
  const { testId } = created;
  return {
    ...{ ...place, again, step },
    move: (answer?: { stepId: string; isInHubspot: boolean }) =>
      moveWorkflowTest(database, {
        ...{ testId, at, platformsSetUp: everyPlatform },
        ...(answer === undefined ? {} : { answer }),
      }),
    read: () => findWorkflowTest(database, { workspaceId, testId, at }),
  };
}

test('a test asks HubSpot for each condition, and walks on with the answer', async () => {
  const { again, connectionId, move, read, step, workspaceId } = await openTest();
  const question = {
    ...{ kind: 'ask', workspaceId, connectionId },
    keys: { email: 'ada@kestrel.example', domain: null },
  };

  expect(await move()).toEqual({ ...question, stepId: step.id });
  expect(await move({ stepId: again.id, isInHubspot: false })).toEqual({
    ...question,
    stepId: step.id,
  });
  expect(await read()).toMatchObject({ status: 'running', steps: [] });

  expect(await move({ stepId: step.id, isInHubspot: true })).toEqual({
    ...question,
    stepId: again.id,
  });
  expect(await move({ stepId: again.id, isInHubspot: false })).toEqual({
    ...{ kind: 'ended', endedRuns: [] },
  });
  expect(await read()).toMatchObject({
    status: 'finished',
    steps: [
      { outcome: 'decided', branch: 'yes', decidedByRuleId: step.rules[0]?.id },
      { outcome: 'not_sent' },
      { outcome: 'decided', branch: 'no' },
    ],
  });
});

test('a test stops where HubSpot is not ready', async () => {
  const { connectionId, move, read } = await openTest();
  await database
    .update(connections)
    .set({ status: 'signed_out', signedOutAt: at })
    .where(eq(connections.id, connectionId ?? ''));
  expect(await move()).toMatchObject({ kind: 'ended' });
  expect(await read()).toMatchObject({
    status: 'finished',
    steps: [{ outcome: 'hubspot_not_ready', branch: null }],
  });
});

test('a test with sample data asks nobody', async () => {
  const { move, read } = await openTest();
  await withSampleData(async () => {
    expect(await move()).toMatchObject({ kind: 'ended' });
  });
  expect(await read()).toMatchObject({ steps: [{ branch: 'no' }] });
});
