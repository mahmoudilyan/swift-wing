import { randomUUID } from 'node:crypto';
import { createWorkflowTest, findWorkflowTest } from '@swift-wing/database';
import { createFakeTreg } from '@swift-wing/enrichment/fake-treg';
import type { FakeTreg } from '@swift-wing/enrichment/fake-treg';
import { createTregClient, tokenFingerprint } from '@swift-wing/enrichment/treg';
import { expect, it, vi } from 'vitest';
import { define, make } from '../../tests/automation-steps.ts';
import { openAutomations } from '../../tests/open-automations.ts';
import { createEnrichmentRunActivities } from '../runs/enrichment-run-activities.ts';
import { createPausedRunRetries, createRunSignals } from '../runs/maintain-runs.ts';
import { runAutomationTest } from './signal-automations.ts';

const automations = await openAutomations();
const { clock, context, database, fake: platforms, query, receiver } = automations;

function openLookups(fake: FakeTreg) {
  const treg = createTregClient({
    url: 'https://treg.example',
    token: 'sample',
    fetch: fake.handle,
    now: () => new Date(),
    log: () => undefined,
  });
  return createEnrichmentRunActivities({
    checkSite: () => Promise.reject(new Error('No website may be read')),
    database,
    log: () => undefined,
    now: () => new Date(),
    source: { mode: 'live', treg, tokenFingerprint: tokenFingerprint('sample') },
  });
}

const people = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    name: `Ada ${String.fromCharCode(97 + (index % 26))}${'x'.repeat(index % 7)}son`,
    company: `company-${String(index)}.example`,
  }));

function sumCosts({ calls }: FakeTreg) {
  return calls.reduce((total, { costMicros }) => total + costMicros, 0);
}

function findPaidTwice({ calls }: FakeTreg) {
  const keys = calls.filter(({ costMicros }) => costMicros > 0).map(({ key }) => key);
  return keys.filter((key, index) => keys.indexOf(key) !== index);
}

async function open(steps: Parameters<typeof define>[1], count: number, allowance?: number) {
  const workspaceId = await automations.createWorkspace(allowance);
  const sheetId = await automations.createList(workspaceId);
  const automation = await automations.createAutomation(workspaceId, define(sheetId, steps));
  await automations.addLeads({ workspaceId, sheetId }, people(count));
  return { ...automation, sheetId };
}

type Automation = Awaited<ReturnType<typeof open>>;

async function dispatchUntil(check: () => Promise<boolean>) {
  await vi.waitFor(
    async () => {
      clock.aheadMs += 6000;
      await automations.dispatchOnce();
      expect(await check()).toBe(true);
    },
    { timeout: 60_000, interval: 250 },
  );
}

async function dispatchTogether(count: number, { workflowId }: Automation) {
  await automations.dispatchOnce();
  await vi.waitFor(async () => {
    const waiting = await query(
      `select l.step_result_id from workflow_lookups l
       join workflow_step_results s on s.id = l.step_result_id where s.workflow_id = $1`,
      [workflowId],
    );
    expect(waiting).toHaveLength(count);
  }, 30_000);
}

async function isOver(automation: Automation) {
  const enrollments = await automation.listEnrollments();
  return enrollments.length > 0 && enrollments.every(({ status }) => status !== 'active');
}

async function listRuns({ sheetId }: Automation) {
  return query<{ status: string; revision: number; pause_reason: string | null; spent: string }>(
    'select status, revision, pause_reason, spent_micros as spent from runs where sheet_id = $1',
    [sheetId],
  );
}

it('looks 120 leads up in one run, and counts what the lookups cost', async () => {
  const fake = createFakeTreg();
  const step = make.find();
  const automation = await open([step, make.ifEmailVerified([make.webhook(receiver.url)])], 120);
  await automations.withWorker(
    async () => {
      await dispatchTogether(120, automation);
      await dispatchUntil(() => isOver(automation));
    },
    { others: { enrichment: openLookups(fake) } },
  );
  const runs = await listRuns(automation);
  expect(runs).toHaveLength(1);
  expect(Number(runs[0]?.spent)).toBe(sumCosts(fake));
  const { statistics } = await automation.read();
  expect(statistics.creditMicros).toBe(sumCosts(fake));
  const [verified] = await query<{ count: string }>(
    `select count(distinct a.row_id) from attempts a join lookups l on l.id = a.lookup_id
     join runs r on r.id = a.run_id
     where r.sheet_id = $1 and a.outcome = 'accepted' and l.verification = 'verified'`,
    [automation.sheetId],
  );
  expect(receiver.calls.length).toBeGreaterThan(0);
  expect(receiver.calls).toHaveLength(Number(verified?.count));
});

it('waits while credits are spent, and repeats no lookup after they are raised', async () => {
  const fake = createFakeTreg();
  const automation = await open([make.find()], 30, 20_000);
  await automations.withWorker(
    async () => {
      await dispatchTogether(30, automation);
      await dispatchUntil(async () => (await listRuns(automation))[0]?.status === 'paused');
      expect((await listRuns(automation))[0]).toMatchObject({
        pause_reason: 'workspace_allowance',
      });
      expect((await automation.read()).state).toMatchObject({ kind: 'no_credits' });
      await query('update workspaces set monthly_allowance_micros = null where id = $1', [
        automation.workspaceId,
      ]);
      await createRunSignals(context)();
      await dispatchUntil(() => isOver(automation));
    },
    { others: { enrichment: openLookups(fake) } },
  );
  expect(await listRuns(automation)).toHaveLength(1);
  expect(findPaidTwice(fake)).toEqual([]);
  expect((await automation.listEnrollments()).every(({ status }) => status === 'finished')).toBe(
    true,
  );
});

it.each([
  ['the balance is empty', 402, 'insufficient_balance'],
  ['no provider answers', 503, 'provider_capacity_unavailable'],
])('goes on by itself after %s', async (_name, status, code) => {
  const fake = createFakeTreg();
  fake.interrupt({ kind: 'refusal', status, code });
  const automation = await open([make.find()], 10);
  await automations.withWorker(
    async () => {
      await dispatchTogether(10, automation);
      await dispatchUntil(async () => (await listRuns(automation))[0]?.status === 'paused');
      expect((await automation.read()).state).toMatchObject({ kind: 'our_problem' });

      await createPausedRunRetries(context)();
      await dispatchUntil(async () => {
        const [run] = await listRuns(automation);
        return run?.status === 'paused' && run.revision > 3;
      });
      expect((await automation.read()).state).toMatchObject({ kind: 'our_problem' });
      const enrollments = await automation.listEnrollments();
      expect(enrollments.filter(({ status }) => status === 'active')).toHaveLength(10);

      fake.interrupt(null);
      clock.aheadMs += 30 * 60_000;
      await createPausedRunRetries(context)();
      await dispatchUntil(() => isOver(automation));
    },
    { others: { enrichment: openLookups(fake) } },
  );
  expect((await automation.read()).state).not.toMatchObject({ kind: 'our_problem' });
  expect(await listRuns(automation)).toHaveLength(1);
  expect(findPaidTwice(fake)).toEqual([]);
  expect((await automation.listEnrollments()).every(({ status }) => status === 'finished')).toBe(
    true,
  );
});

async function rehearse(automation: Automation, definition: ReturnType<typeof define>) {
  const [row] = await query<{ id: string }>('select id from sheet_rows where sheet_id = $1', [
    automation.sheetId,
  ]);
  const created = await createWorkflowTest(database, {
    workspaceId: automation.workspaceId,
    userId: 'user_1',
    requestId: randomUUID(),
    workflowId: automation.workflowId,
    definition,
    sheetId: automation.sheetId,
    rowId: row?.id ?? '',
  });
  if (created.status !== 'created') {
    throw new Error(created.status);
  }
  await runAutomationTest(automations.signalWithStart, created.testId);
  const handle = automations
    .getTemporal()
    .client.workflow.getHandle(`automation-test-${created.testId}`);
  return {
    finish: () => handle.result(),
    read: () =>
      findWorkflowTest(database, {
        workspaceId: automation.workspaceId,
        testId: created.testId,
        at: context.now(),
      }),
  };
}

function countEverything({ workspaceId }: Automation) {
  return query(
    `select (select count(*) from sheets where workspace_id = $1) as lists,
       (select count(*) from sheet_rows r join sheets s on s.id = r.sheet_id
        where s.workspace_id = $1 and r.deleted_at is null) as leads,
       (select count(*) from sheet_columns c join sheets s on s.id = c.sheet_id
        where s.workspace_id = $1) as columns,
       (select jsonb_agg(r.values order by r.id) from sheet_rows r
        join sheets s on s.id = r.sheet_id where s.workspace_id = $1) as values,
       (select count(*) from workflow_enrollments where workspace_id = $1) as enrollments,
       (select count(*) from audience_additions m join audiences a on a.id = m.audience_id
        where a.workspace_id = $1) as additions`,
    [workspaceId],
  );
}

it('rehearses with real lookups, and changes and sends nothing', async () => {
  const fake = createFakeTreg();
  const automation = await open([make.wait(1)], 1);
  await automations.connect(automation.workspaceId, 'hubspot');
  await automations.connect(automation.workspaceId, 'slack');
  platforms.requests.length = 0;
  const otherId = await automations.createList(automation.workspaceId, 'Second list');
  const before = await countEverything(automation);
  const definition = define(automation.sheetId, [
    make.find(),
    make.wait(3),
    make.changeList('add', otherId),
    make.audience(randomUUID()),
    make.hubspot(),
    make.slack('group', 'Hello'),
    make.webhook(receiver.url),
  ]);
  const test = await automations.withWorker(
    async () => {
      const { finish, read } = await rehearse(automation, definition);
      await vi.waitFor(
        async () => {
          expect(await read()).toMatchObject({ status: 'finished' });
        },
        { timeout: 30_000, interval: 200 },
      );
      await finish();
      return read();
    },
    { others: { enrichment: openLookups(fake) } },
  );
  expect(fake.calls.length).toBeGreaterThan(0);
  expect(test?.creditMicros).toBe(sumCosts(fake));
  expect(test?.steps).toHaveLength(7);
  expect(platforms.requests).toHaveLength(0);
  expect(receiver.calls).toHaveLength(0);
  expect(await countEverything(automation)).toEqual(before);
});

it('ends a test after five minutes, and its lookups with it', async () => {
  const automation = await open([make.wait(1)], 1);
  const definition = define(automation.sheetId, [make.find()]);
  const test = await automations.withWorker(
    async () => {
      const { finish, read } = await rehearse(automation, definition);
      await finish();
      return read();
    },
    { tools: { signalWithStart: () => Promise.resolve(false) } },
  );
  expect(test?.status).toBe('failed');
  expect(await listRuns(automation)).toMatchObject([{ status: 'ending' }]);
});
