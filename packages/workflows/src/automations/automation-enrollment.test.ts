import { createHmac, randomUUID } from 'node:crypto';
import { createSigningSecret } from '@swift-wing/connections';
import { deleteWorkflow, sendStepAgain } from '@swift-wing/database';
import { expect, it } from 'vitest';
import { define, make } from '../../tests/automation-steps.ts';
import { openAutomations } from '../../tests/open-automations.ts';

const automations = await openAutomations();
const { receiver } = automations;

async function start(
  steps: Parameters<typeof define>[1],
  leads: Parameters<typeof automations.addLeads>[1],
  workspaceId?: string,
) {
  const workspace = workspaceId ?? (await automations.createWorkspace());
  const sheetId = await automations.createList(workspace);
  const automation = await automations.createAutomation(workspace, define(sheetId, steps));
  await automations.addLeads({ workspaceId: workspace, sheetId }, leads);
  await automations.dispatchOnce();
  return { ...automation, sheetId };
}

const ada = { name: 'Ada Okafor', company: 'Kestrel', work_email: 'ada@kestrel.example' };

function verify(call: (typeof receiver.calls)[number], workspaceId: string) {
  const { 'swiftwing-signature': signature, 'swiftwing-timestamp': timestamp } = call.headers;
  const secret = createSigningSecret('k'.repeat(32), workspaceId);
  const digest = createHmac('sha256', secret).update(`${String(timestamp)}.${call.body}`);
  return signature === `sha256=${digest.digest('hex')}`;
}

it('tries a webhook three times with one ID and a valid signature each time', async () => {
  receiver.answerWith((_call, count) => (count < 3 ? 503 : 200));
  const step = make.webhook(`${receiver.url}/leads`);
  const automation = await automations.withWorker(async () => {
    const started = await start([step], [ada]);
    await automations.finishAll(started);
    return started;
  });
  expect(receiver.calls).toHaveLength(3);
  expect(new Set(receiver.calls.map(({ headers }) => headers['swiftwing-id'])).size).toBe(1);
  expect(receiver.calls.every((call) => verify(call, automation.workspaceId))).toBe(true);
  expect(await automation.listEnrollments()).toMatchObject([{ status: 'finished' }]);
  expect(await automation.listResults()).toMatchObject([{ status: 'passed', outcome: 'sent' }]);
});

it('waits between tries, even when a webhook asks to be called again at once', async () => {
  receiver.answerWith((_call, count) =>
    count < 12 ? { status: 429, headers: { 'retry-after': '0' } } : 200,
  );
  await automations.withWorker(async () => {
    await automations.finishAll(await start([make.webhook(receiver.url)], [ada]));
  });
  const times = receiver.calls.map(({ headers }) => Number(headers['swiftwing-timestamp']));
  expect(times).toHaveLength(12);
  expect((times.at(-1) ?? 0) - (times[0] ?? 0)).toBeGreaterThanOrEqual(50);
});

it('gives a webhook up after a day without an answer', async () => {
  receiver.answerWith(() => 503);
  const automation = await automations.withWorker(async () => {
    const started = await start([make.webhook(receiver.url)], [ada]);
    await automations.finishAll(started);
    return started;
  });
  expect(await automation.listResults()).toMatchObject([
    { status: 'failed', failure_code: 'no_answer' },
  ]);
  expect(receiver.calls.length).toBeGreaterThan(20);
});

it('finishes a lead on the version it started with', async () => {
  const [first, second] = [
    make.webhook(`${receiver.url}/one`),
    make.webhook(`${receiver.url}/two`),
  ];
  await automations.withWorker(async () => {
    const automation = await start([make.wait(3), first], [ada]);
    const changed = define(automation.sheetId, [second]);
    expect(await automation.save(1, changed)).toMatchObject({ status: 'saved' });
    await automations.addLeads(automation, [{ name: 'Bo Lind' }]);
    await automations.dispatchOnce();
    await automations.finishAll(automation);
    expect(await automation.listEnrollments()).toMatchObject([
      { status: 'finished' },
      { status: 'finished' },
    ]);
  });
  expect(receiver.calls.map(({ path }) => path).toSorted()).toEqual(['/one', '/two']);
  expect(receiver.calls.find(({ path }) => path === '/one')?.body).toContain('Ada Okafor');
});

it('lets leads that are inside finish after it is switched off, and starts no others', async () => {
  await automations.withWorker(async () => {
    const automation = await start([make.wait(1), make.webhook(receiver.url)], [ada]);
    await automation.turn(false);
    await automations.addLeads(automation, [{ name: 'Bo Lind' }]);
    await automations.dispatchOnce();
    await automations.finishAll(automation);
    expect(await automation.listEnrollments()).toMatchObject([{ status: 'finished' }]);
  });
  expect(receiver.calls).toHaveLength(1);
});

it('sends nothing after its workflow was deleted during a wait', async () => {
  await automations.withWorker(async () => {
    const automation = await start([make.wait(1), make.webhook(receiver.url)], [ada]);
    await deleteWorkflow(automations.database, automation);
    await automations.finishAll(automation);
    expect(await automation.listEnrollments()).toMatchObject([{ status: 'cancelled' }]);
  });
  expect(receiver.calls).toHaveLength(0);
});

it('writes 41 leads into one Slack message with escaped text', async () => {
  const workspaceId = await automations.createWorkspace();
  await automations.connect(workspaceId, 'slack');
  const leads = Array.from({ length: 41 }, (_, index) => ({
    name: `Lead <!channel> ${String(index)}`,
    company: 'Bell & Sons',
  }));
  const automation = await automations.withWorker(async () => {
    const started = await start([make.slack('group', 'New leads')], leads, workspaceId);
    await automations.finishAll(started);
    return started;
  });
  expect(automations.fake.messages).toHaveLength(1);
  const lines = automations.fake.messages[0]?.text.split('\n') ?? [];
  expect(lines).toHaveLength(23);
  expect(lines[0]).toBe('New leads');
  expect(lines[1]).toMatch(/^Lead &lt;!channel&gt; \d+, Bell &amp; Sons$/);
  expect(lines[21]).toBe('and 21 more');
  expect(lines[22]).toBe(
    `<http://localhost:5173/workflows/${automation.workflowId}|Route &lt;new&gt; leads>`,
  );
  const enrollments = await automation.listEnrollments();
  expect(enrollments.filter(({ status }) => status === 'finished')).toHaveLength(41);
});

it('sends exactly the refused leads again after the mapping was corrected', async () => {
  const workspaceId = await automations.createWorkspace();
  await automations.connect(workspaceId, 'hubspot');
  automations.fake.changeContactRules({ requiredProperties: ['country'] });
  const step = make.hubspot();
  const leads = Array.from({ length: 96 }, (_, index) => ({
    name: `Lead ${String(index)}`,
    work_email: `lead${String(index)}@kestrel.example`,
    country: index < 6 ? '' : 'Norway',
  }));
  await automations.withWorker(async () => {
    const automation = await start([step], leads, workspaceId);
    await automations.finishAll(automation);
    const failed = (await automation.listResults()).filter(({ status }) => status === 'failed');
    expect(failed).toHaveLength(6);
    expect(failed[0]).toMatchObject({ failure_code: 'missing_property' });
    expect(automations.fake.contacts.size).toBe(90);

    const corrected = {
      ...step,
      mapping: step.mapping.map((row) =>
        row.property === 'country' ? { ...row, fixed: 'Germany' } : row,
      ),
    };
    await automation.save(1, define(automation.sheetId, [corrected]));
    const again = { ...automation, stepId: step.id, version: 2, at: automations.context.now() };
    const presses = await Promise.all([
      sendStepAgain(automations.database, again),
      sendStepAgain(automations.database, again),
    ]);
    expect(presses.every(({ status }) => status === 'sent')).toBe(true);
    automations.fake.requests.length = 0;
    await automations.dispatchOnce();
    await automations.finishAll(automation);
    const upserts = automations.fake.requests.filter(({ path }) => path.endsWith('/upsert'));
    expect(upserts).toHaveLength(6);
    expect(automations.fake.contacts.size).toBe(96);
    expect(automations.fake.contacts.get('lead0@kestrel.example')).toMatchObject({
      country: 'Germany',
    });
  });
  automations.fake.changeContactRules({ requiredProperties: [] });
});

it('says who is signed out instead of asking forever', async () => {
  const workspaceId = await automations.createWorkspace();
  await automations.connect(workspaceId, 'hubspot');
  automations.fake.signOut('hubspot');
  const automation = await automations.withWorker(async () => {
    const started = await start([make.hubspot()], [ada], workspaceId);
    await automations.finishAll(started);
    return started;
  });
  expect(await automation.listResults()).toMatchObject([
    { status: 'failed', failure_code: 'signed_out' },
  ]);
});

it('keeps lead values, messages and addresses out of the Temporal history', async () => {
  const workspaceId = await automations.createWorkspace();
  await automations.connect(workspaceId, 'slack');
  receiver.answerWith((_call, count) => (count === 1 ? 500 : 200));
  const secretPath = randomUUID();
  const steps = [
    make.webhook(`${receiver.url}/${secretPath}`),
    make.slack('lead', 'Welcome aboard'),
  ];
  const texts = await automations.withWorker(async () => {
    const automation = await start(steps, [ada], workspaceId);
    await automations.finishAll(automation);
    return automations.readHistories(automation);
  });
  expect(texts).toContain('automationEnrollment');
  expect(texts).not.toMatch(/Okafor|kestrel\.example|Welcome aboard/i);
  expect(texts).not.toContain(secretPath);
  expect(JSON.stringify(automations.log.mock.calls)).not.toMatch(/Okafor|kestrel\.example/i);
});
