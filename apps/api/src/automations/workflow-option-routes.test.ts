import { randomUUID } from 'node:crypto';
import {
  handWorkflowsSchema,
  startedWorkflowTestSchema,
  workflowOptionsSchema,
} from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { describeWorkflow, openWorkflowsApi, waitADay } from '../../tests/open-workflows-api.ts';

const { clock, database, fake, openWorkspace, signals } = await openWorkflowsApi();
const channels = '/workflow-options/slack-channels';
const properties = '/workflow-options/hubspot-properties';

async function describeTest(workspace: Awaited<ReturnType<typeof openWorkspace>>) {
  const { rowIds, sheetId } = await workspace.createList(['Ada', 'Bo']);
  return {
    requestId: randomUUID(),
    workflowId: null,
    definition: describeWorkflow({ type: 'by_hand', sheetId: null }, [waitADay()]),
    sheetId,
    rowId: rowIds[0],
  };
}

test('starts one test at a time for a person, once for a request', async () => {
  const workspace = await openWorkspace();
  const input = await describeTest(workspace);

  const first = await workspace.send('POST', '/workflow-tests', input);
  const repeated = await workspace.send('POST', '/workflow-tests', input);
  const second = await workspace.send('POST', '/workflow-tests', {
    ...input,
    requestId: randomUUID(),
  });

  const { id } = startedWorkflowTestSchema.parse(first.body);
  expect(first.status).toBe(202);
  expect(repeated).toEqual(first);
  expect(second).toMatchObject({ status: 409, body: { error: 'A test is already running.' } });
  expect(signals).toEqual([`automation-test-${id}`, `automation-test-${id}`]);
  const { body } = await workspace.send('GET', `/workflow-tests/${id}`);
  expect(body).toMatchObject({ id, status: 'running', creditMicros: 0, lead: { name: 'Ada' } });
  const stranger = await openWorkspace();
  expect((await stranger.send('GET', `/workflow-tests/${id}`)).status).toBe(404);
  await database.$client.query(
    `update workflow_tests set created_at = now() - interval '7 minutes' where id = $1`,
    [id],
  );
  const later = await workspace.send('POST', '/workflow-tests', {
    ...input,
    requestId: randomUUID(),
  });
  expect(later.status).toBe(202);
});

test('tests no workflow with problems, and no lead of another workspace', async () => {
  const workspace = await openWorkspace();
  const input = await describeTest(workspace);
  const empty = { ...input, definition: { ...input.definition, steps: [] } };
  expect(await workspace.send('POST', '/workflow-tests', empty)).toMatchObject({
    status: 422,
    body: { error: 'Add a step', problems: [{ stepId: null }] },
  });
  const stranger = await openWorkspace();
  expect((await stranger.send('POST', '/workflow-tests', input)).status).toBe(404);
});

test('gives the panels what they need, with a secret of their own for each workspace', async () => {
  const workspace = await openWorkspace();
  const { sheetId } = await workspace.createList(['Ada', 'Bo']);
  await workspace.connect('slack');

  const { body } = await workspace.send('GET', '/workflow-options');
  const options = workflowOptionsSchema.parse(body);
  expect(options).toMatchObject({
    isSample: false,
    lists: [{ id: sheetId, name: 'Freight buyers' }],
    accounts: {
      slack: { state: 'connected' },
      hubspot: { state: 'not_connected', readsCompanies: false },
    },
    webhooks: { setUp: true, allowsPrivate: false },
  });
  expect(options.webhooks.signingSecret).toMatch(/^whsec_/);
  const stranger = await openWorkspace();
  const theirs = workflowOptionsSchema.parse(
    (await stranger.send('GET', '/workflow-options')).body,
  );
  expect(theirs.lists).toEqual([]);
  expect(theirs.webhooks.signingSecret).not.toBe(options.webhooks.signingSecret);

  const leads = `/workflow-options/leads?sheetId=${sheetId}`;
  expect((await workspace.send('GET', `${leads}&search=ada`)).body).toMatchObject([
    { name: 'Ada', company: 'Kestrel' },
  ]);
  expect((await stranger.send('GET', leads)).body).toEqual([]);
});

test('lists Slack channels, and asks Slack once in five minutes', async () => {
  const workspace = await openWorkspace();
  expect(await workspace.send('GET', channels)).toMatchObject({
    status: 409,
    body: { error: "Slack isn't connected." },
  });
  await workspace.connect('slack');
  fake.requests.length = 0;

  expect((await workspace.send('GET', `${channels}?search=%23SAL`)).body).toEqual([
    { id: 'C0SALES', name: 'sales' },
  ]);
  expect((await workspace.send('GET', channels)).body).toHaveLength(2);
  expect(fake.requests).toHaveLength(1);
  clock.aheadMs += 6 * 60_000;
  await workspace.send('GET', channels);
  expect(fake.requests).toHaveLength(2);
  clock.aheadMs = 0;
});

test('lists HubSpot properties, and says when HubSpot is gone or silent', async () => {
  const workspace = await openWorkspace();
  const notConnected = { status: 409, body: { error: "HubSpot isn't connected." } };
  expect(await workspace.send('GET', properties)).toMatchObject(notConnected);
  await workspace.connect('hubspot');
  fake.interrupt({
    platform: 'hubspot',
    path: /properties/,
    times: 10,
    answer: { status: 503 },
  });
  expect(await workspace.send('GET', properties)).toMatchObject({
    status: 502,
    body: { error: "HubSpot didn't answer. Try again." },
  });
  fake.clearInterruptions();
  const { body } = await workspace.send('GET', properties);
  expect(body).toContainEqual({ name: 'country', label: 'Country/Region' });
  expect(JSON.stringify(body)).not.toContain('createdate');

  const signedOut = await openWorkspace();
  await signedOut.connect('hubspot');
  fake.signOut('hubspot');
  expect(await signedOut.send('GET', properties)).toMatchObject(notConnected);
});

test('lists the workflows that are on and start by hand from a list', async () => {
  const workspace = await openWorkspace();
  const { sheetId } = await workspace.createList(['Ada']);
  const other = await workspace.createList(['Bo']);
  const byHand = (id: string | null) =>
    describeWorkflow({ type: 'by_hand', sheetId: id }, [waitADay()]);
  const joins = describeWorkflow({ type: 'lead_joins_list', sheetId }, [waitADay()]);
  const anyList = await workspace.create(byHand(null), { isOn: true });
  const thisList = await workspace.create(byHand(sheetId), { isOn: true });
  await workspace.create(byHand(other.sheetId), { isOn: true });
  await workspace.create(byHand(null));
  await workspace.create(joins, { isOn: true });

  const address = `/workflow-options/by-hand?sheetId=${sheetId}`;
  const { body } = await workspace.send('GET', address);
  const stranger = await openWorkspace();

  expect(handWorkflowsSchema.parse(body).map(({ id }) => id)).toEqual(
    [anyList.id, thisList.id].toSorted(),
  );
  expect((await stranger.send('GET', address)).body).toEqual([]);
});
