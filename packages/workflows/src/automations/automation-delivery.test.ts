import { nudgeAutomations } from './signal-automations.ts';
import { expect, it, vi } from 'vitest';
import { define, make } from '../../tests/automation-steps.ts';
import { openAutomations } from '../../tests/open-automations.ts';

const automations = await openAutomations();
const { fake, receiver } = automations;
const ada = { name: 'Ada Okafor', company: 'Kestrel', work_email: 'ada@kestrel.example' };
type Steps = Parameters<typeof define>[1];
type Options = Parameters<typeof automations.withWorker>[1];

async function open(steps: Steps) {
  const workspaceId = await automations.createWorkspace();
  await automations.connect(workspaceId, 'slack');
  await automations.connect(workspaceId, 'hubspot');
  const sheetId = await automations.createList(workspaceId);
  const automation = await automations.createAutomation(workspaceId, define(sheetId, steps));
  await automations.addLeads({ workspaceId, sheetId }, [ada]);
  fake.requests.length = 0;
  return { ...automation, sheetId };
}

async function run(steps: Steps, options?: Options) {
  const automation = await open(steps);
  await automations.withWorker(async () => {
    await automations.dispatchOnce();
    await automations.finishAll(automation);
  }, options);
  return automation;
}

async function crashOnFirstSave() {
  await automations.query('create sequence saves');
  await automations.query(`create function crash() returns trigger language plpgsql as $$
    begin
      if nextval('saves') = 1 then raise exception 'crash'; end if;
      return new;
    end $$`);
  await automations.query(`create trigger crash before update on workflow_sends
    for each row when (new.answered_at is not null) execute function crash()`);
  return async () => {
    await automations.query('drop function crash cascade');
    await automations.query('drop sequence saves');
  };
}

const countRequests = (path: RegExp) =>
  fake.requests.filter((request) => path.test(request.path)).length;

it('keeps one contact when the worker stops between sending and saving', async () => {
  const repair = await crashOnFirstSave();
  const automation = await run([make.hubspot('Norway')]).finally(repair);
  const upserts = fake.requests.filter(({ path }) => path.endsWith('/upsert'));
  const traces = upserts.map(({ body }) => /"objectWriteTraceId":"([^"]+)"/.exec(body)?.[1]);
  expect(traces).toHaveLength(2);
  expect(traces[0]).toBeDefined();
  expect(new Set(traces).size).toBe(1);
  expect(fake.contacts.size).toBe(1);
  expect(await automation.listResults()).toMatchObject([{ status: 'passed', outcome: 'sent' }]);
});

it.each(['lead', 'group'] as const)(
  'posts a message for a %s once when the worker stops before saving',
  async (each) => {
    const repair = await crashOnFirstSave();
    const automation = await run([make.slack(each, 'Hello')]).finally(repair);
    expect(fake.messages).toHaveLength(1);
    expect(await automation.listResults()).toMatchObject([
      { status: 'failed', failure_code: 'maybe_posted' },
    ]);
  },
);

it('posts once after Slack asked to wait', async () => {
  const path = /chat\.postMessage$/;
  fake.interrupt({
    platform: 'slack',
    path,
    answer: { status: 429, headers: { 'retry-after': '30' } },
  });
  const automation = await run([make.slack('lead', 'Hello')]);
  expect(countRequests(path)).toBe(2);
  expect(fake.messages).toHaveLength(1);
  expect(await automation.listResults()).toMatchObject([{ status: 'passed' }]);
});

it('says that a channel is gone', async () => {
  const step = { ...make.slack('lead', 'Hello'), channel: { id: 'C0GONE', name: 'gone' } };
  const automation = await run([step]);
  expect(await automation.listResults()).toMatchObject([{ failure_code: 'channel_missing' }]);
});

it('sends sample data to nobody, and lets the leads go on', async () => {
  await automations.query(`update data_source set data_kind = 'sample'`);
  const steps = [make.webhook(receiver.url), make.hubspot(), make.slack('lead', 'Hello')];
  const automation = await run(steps).finally(() =>
    automations.query(`update data_source set data_kind = 'live'`),
  );
  expect(receiver.calls).toHaveLength(0);
  expect(fake.requests).toHaveLength(0);
  expect(await automation.listEnrollments()).toMatchObject([{ status: 'finished' }]);
  expect(await automation.listResults()).toHaveLength(3);
});

it('never calls a name that leads into a private network', async () => {
  const findAddresses = vi.fn(() => Promise.resolve([{ address: '127.0.0.1', family: 4 }]));
  const { port } = new URL(receiver.url);
  const automation = await run([make.webhook(`https://hooks.kestrel.example:${port}/leads`)], {
    tools: { findAddresses, webhooks: { signingKey: 'k'.repeat(32), allowsPrivate: false } },
  });
  expect(findAddresses).toHaveBeenCalled();
  expect(receiver.calls).toHaveLength(0);
  expect(await automation.listResults()).toMatchObject([
    { status: 'failed', failure_code: 'address_blocked' },
  ]);
});

it('starts and sends each lead once with five dispatchers at the same time', async () => {
  const automation = await open([make.webhook(receiver.url)]);
  const people = Array.from({ length: 30 }, (_, index) => ({ name: `Lead ${String(index)}` }));
  await automations.addLeads(automation, people);
  await automations.withWorker(async () => {
    await Promise.all(Array.from({ length: 5 }, automations.dispatchOnce));
    await automations.finishAll(automation);
  });
  expect(await automation.listEnrollments()).toHaveLength(31);
  expect(new Set(receiver.calls.map(({ body }) => body)).size).toBe(31);
  expect(receiver.calls).toHaveLength(31);
});

it('needs nothing but a nudge to move leads from an import to a webhook', async () => {
  const automation = await open([make.webhook(receiver.url)]);
  await automations.withWorker(async () => {
    expect(await nudgeAutomations(automations.signalWithStart)).toBe(true);
    await vi.waitFor(
      async () => {
        expect(await automation.listEnrollments()).toMatchObject([{ status: 'finished' }]);
      },
      { timeout: 10_000, interval: 100 },
    );
    await automations.getTemporal().client.workflow.getHandle('automation-dispatcher').terminate();
  });
  expect(receiver.calls).toHaveLength(1);
});
