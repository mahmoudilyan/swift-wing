import { randomUUID } from 'node:crypto';
import { createWorkflowTest, findWorkflowTest } from '@swift-wing/database';
import { hubspotCompaniesScope } from '@swift-wing/shared';
import type { WorkflowStep } from '@swift-wing/shared';
import { beforeEach, expect, it } from 'vitest';
import { define, make } from '../../tests/automation-steps.ts';
import { openAutomations } from '../../tests/open-automations.ts';
import { runAutomationTest } from './signal-automations.ts';

const automations = await openAutomations();
const { context, database, fake, query, receiver } = automations;
const ada = { name: 'Ada Okafor', company: 'Kestrel', work_email: 'ada@kestrel.example' };
const eve = { name: 'Eve Berg', company: 'Fans', work_email: 'eve@fans.example' };
const contactsPath = /contacts\/batch\/read$/;

beforeEach(() => {
  fake.companies.length = 0;
  fake.changeSignIn('hubspot', { withheldScopes: [] });
});

async function open(steps: WorkflowStep[], leads = [ada, eve]) {
  const workspaceId = await automations.createWorkspace();
  await automations.connect(workspaceId, 'hubspot');
  const sheetId = await automations.createList(workspaceId);
  const automation = await automations.createAutomation(workspaceId, define(sheetId, steps));
  await automations.addLeads({ workspaceId, sheetId }, leads);
  fake.requests.length = 0;
  return { ...automation, sheetId };
}

type Automation = Awaited<ReturnType<typeof open>>;

async function run(steps: WorkflowStep[], leads?: (typeof ada)[]) {
  const automation = await open(steps, leads);
  await automations.withWorker(async () => {
    await automations.dispatchOnce();
    await automations.finishAll(automation);
  });
  return automation;
}

const countQuestions = () =>
  fake.requests.filter(({ path }) => path.endsWith('/contacts/batch/read')).length;

it('takes a lead that is in HubSpot down one branch, and others down the other', async () => {
  fake.contacts.set(ada.work_email, { email: ada.work_email, lifecyclestage: 'lead' });
  const [known, stranger] = [make.wait(1), make.webhook(receiver.url)];
  const step = make.ifInHubspot([known], [stranger]);
  const automation = await run([step]);

  const results = await automation.listResults();
  expect(results.filter(({ step_id }) => step_id === step.id)).toMatchObject([
    { status: 'passed', outcome: 'decided' },
    { status: 'passed', outcome: 'decided' },
  ]);
  expect(results.filter(({ step_id }) => step_id === known.id)).toHaveLength(1);
  expect(receiver.calls.map(({ body }) => body)).toEqual([expect.stringContaining('Eve Berg')]);
  expect(countQuestions()).toBe(2);
  expect(fake.requests.every(({ path }) => path.endsWith('/read'))).toBe(true);
});

it('asks again until HubSpot answers, and decides nothing before', async () => {
  fake.contacts.set(ada.work_email, { email: ada.work_email, lifecyclestage: 'lead' });
  fake.interrupt({ platform: 'hubspot', path: contactsPath, answer: { status: 503 } });
  const automation = await run([make.ifInHubspot([], [make.webhook(receiver.url)])], [ada]);
  expect(countQuestions()).toBeGreaterThan(1);
  expect(receiver.calls).toHaveLength(0);
  expect(await automation.listResults()).toMatchObject([
    { status: 'passed', outcome: 'decided', branch: 'yes' },
  ]);
});

it('stops the lead after a day without an answer', async () => {
  const automation = await open([make.ifInHubspot([], [make.webhook(receiver.url)])], [ada]);
  fake.interrupt({
    ...{ platform: 'hubspot', path: contactsPath, times: 1000, answer: { status: 503 } },
  });
  await automations.withWorker(async () => {
    await automations.dispatchOnce();
    await automations.finishAll(automation);
  });
  expect(await automation.listEnrollments()).toMatchObject([{ status: 'stopped' }]);
  expect(await automation.listResults()).toMatchObject([
    { status: 'failed', failure_code: 'no_answer' },
  ]);
  expect(receiver.calls).toHaveLength(0);
});

async function rehearse(automation: Automation, steps: WorkflowStep[]) {
  const { sheetId, workflowId, workspaceId } = automation;
  const [row] = await query<{ id: string }>('select id from sheet_rows where sheet_id = $1', [
    sheetId,
  ]);
  const created = await createWorkflowTest(database, {
    ...{ workspaceId, userId: 'user_1', requestId: randomUUID(), workflowId, sheetId },
    ...{ definition: define(sheetId, steps), rowId: row?.id ?? '' },
  });
  const testId = created.status === 'created' ? created.testId : '';
  await automations.withWorker(async () => {
    await runAutomationTest(automations.signalWithStart, testId);
    const { workflow } = automations.getTemporal().client;
    await workflow.getHandle(`automation-test-${testId}`).result();
  });
  return findWorkflowTest(database, { workspaceId, testId, at: context.now() });
}

it('asks HubSpot in a test too, and sends nothing', async () => {
  fake.contacts.set(ada.work_email, { email: ada.work_email, lifecyclestage: 'lead' });
  fake.interrupt({ platform: 'hubspot', path: contactsPath, answer: { status: 503 } });
  const automation = await open([make.wait(1)], [ada]);
  const test = await rehearse(automation, [make.ifInHubspot([make.webhook(receiver.url)])]);
  expect(test).toMatchObject({
    status: 'finished',
    steps: [{ outcome: 'decided', branch: 'yes' }, { outcome: 'not_sent' }],
  });
  expect(countQuestions()).toBe(2);
  expect(receiver.calls).toHaveLength(0);
});

it('says in a test that HubSpot may not be asked yet', async () => {
  fake.changeSignIn('hubspot', { withheldScopes: [hubspotCompaniesScope] });
  const automation = await open([make.wait(1)], [ada]);
  const test = await rehearse(automation, [make.ifInHubspot([make.webhook(receiver.url)])]);
  expect(test).toMatchObject({ status: 'finished', steps: [{ outcome: 'hubspot_not_ready' }] });
  expect(fake.requests).toEqual([]);
});
