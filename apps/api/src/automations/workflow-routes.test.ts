import { randomUUID } from 'node:crypto';
import {
  activateEnrollments,
  claimSend,
  deliverNextEvent,
  openStep,
  saveSend,
} from '@swift-wing/database';
import {
  workflowDetailSchema,
  workflowFailuresSchema,
  workflowListSchema,
  workflowProblemsSchema,
} from '@swift-wing/shared';
import type { WorkflowStep } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { describeWorkflow, openWorkflowsApi, waitADay } from '../../tests/open-workflows-api.ts';

const api = await openWorkflowsApi();
const { database, openWorkspace, signals } = api;
const byHand = { type: 'by_hand', sheetId: null } as const;
const joins = (sheetId: string | null) => ({ type: 'lead_joins_list', sheetId }) as const;
const nobody = { error: 'This workflow does not exist.' };
const invalid = { status: 400, body: { error: 'The request is not valid.' } };

const callWebhook = (): WorkflowStep => ({
  id: randomUUID(),
  type: 'call_webhook',
  url: 'https://hooks.kestrel.example/leads',
});

test('creates a workflow once for a request, always off, and reads it back as it was sent', async () => {
  const { createList, send } = await openWorkspace();
  const { sheetId } = await createList(['Ada']);
  const definition = describeWorkflow(joins(sheetId), [waitADay()]);
  const input = { requestId: randomUUID(), name: '  Welcome  ', definition };

  const answers = await Promise.all([
    send('POST', '/workflows', input),
    send('POST', '/workflows', input),
  ]);

  const created = { status: 201, body: { id: input.requestId, version: 1 } };
  expect(answers).toEqual([created, created]);
  const { body } = await send('GET', `/workflows/${input.requestId}`);
  expect(workflowDetailSchema.parse(body)).toMatchObject({
    name: 'Welcome',
    enabled: false,
    version: 1,
    definition,
    problems: [],
    state: { kind: 'not_run' },
  });
  const list = workflowListSchema.parse((await send('GET', '/workflows?state=off')).body);
  expect(list).toMatchObject({ total: 1, inUse: 0, matching: 1, workflows: [{ name: 'Welcome' }] });
  const none = workflowListSchema.parse((await send('GET', '/workflows?search=zzz')).body);
  expect(none).toMatchObject({ total: 1, matching: 0, workflows: [] });
});

test('lets one of two people save, and saves nothing that did not change', async () => {
  const { create, send } = await openWorkspace();
  const { url } = await create(describeWorkflow(byHand, [waitADay()]));
  const save = () =>
    send('PUT', url, { baseVersion: 1, definition: describeWorkflow(byHand, [waitADay()]) });

  const answers = await Promise.all([save(), save()]);

  expect(answers.map(({ status }) => status).toSorted()).toEqual([200, 409]);
  expect(answers.find(({ status }) => status === 409)?.body).toMatchObject({
    error: 'Someone else saved this workflow first.',
  });
  const { definition } = workflowDetailSchema.parse((await send('GET', url)).body);
  const same = await send('PUT', url, { baseVersion: 2, definition });
  expect(same.body).toEqual({ version: 2, onTheirWay: 0 });
});

test('says what is wrong with a workflow, with the step', async () => {
  const { create, createList, send } = await openWorkspace();
  const other = await (await openWorkspace()).createList(['Eve']);
  const { sheetId } = await createList(['Ada']);
  const post = async (definition: object) => {
    const answer = await send('POST', '/workflows', {
      requestId: randomUUID(),
      name: 'Welcome',
      definition,
    });
    expect(answer.status).toBe(422);
    return workflowProblemsSchema.parse(answer.body);
  };

  expect(await post(describeWorkflow(joins(null), [waitADay()]))).toMatchObject({
    error: 'Choose a list',
    problems: [{ stepId: null, field: 'sheetId', blocks: 'save' }],
  });
  expect(await post(describeWorkflow(joins(other.sheetId), [waitADay()]))).toMatchObject({
    problems: [{ field: 'sheetId' }],
  });
  const steps = Array.from({ length: 51 }, waitADay);
  const { problems } = await post(describeWorkflow(joins(sheetId), steps));
  expect(problems[0]?.stepId).toBe(steps[50]?.id);

  const hubspot: WorkflowStep = {
    id: randomUUID(),
    type: 'send_to_hubspot',
    mapping: [
      {
        property: 'email',
        label: 'Email',
        source: { kind: 'field', field: 'work_email' },
        fixed: null,
      },
    ],
  };
  const { url } = await create(describeWorkflow(byHand, [hubspot]));
  const refused = await send('PATCH', url, { enabled: true });
  expect(refused.status).toBe(422);
  expect(workflowProblemsSchema.parse(refused.body).problems).toMatchObject([
    { stepId: hubspot.id, blocks: 'use' },
  ]);
  expect((await send('GET', url)).body).toMatchObject({ enabled: false });
  expect(signals).toEqual([]);
});

test('refuses requests it cannot read, whatever their size or depth', async () => {
  const { create, send } = await openWorkspace();
  const { url } = await create(describeWorkflow(byHand, [waitADay()]));
  const long = { requestId: randomUUID(), name: 'x'.repeat(130 * 1024) };
  const steps = `${'{"type":"if_else","yes":['.repeat(4000)}${']}'.repeat(4000)}`;
  const deep = `{"baseVersion":1,"definition":{"schema":1,"timeZone":"UTC","start":null,"steps":[${steps}]}}`;

  expect(await send('POST', '/workflows', long)).toEqual(invalid);
  expect(await send('PUT', url, deep)).toEqual(invalid);
  expect(await send('PATCH', url, { name: 'New', enabled: true })).toEqual(invalid);
  expect(await send('GET', '/workflows?state=gone')).toEqual(invalid);
});

test('renames, switches and deletes, and tells the worker', async () => {
  const { create, send } = await openWorkspace();
  const { url } = await create(describeWorkflow(byHand, [waitADay()]));

  expect((await send('PATCH', url, { name: 'Hello' })).body).toEqual({
    name: 'Hello',
    enabled: false,
    onTheirWay: 0,
  });
  expect((await send('PATCH', url, { enabled: true })).body).toEqual({
    name: 'Hello',
    enabled: true,
    onTheirWay: 0,
  });
  expect(signals).toEqual(['automation-dispatcher']);
  expect(await send('DELETE', url)).toEqual({ status: 204, body: undefined });
  expect(await send('GET', url)).toEqual({ status: 404, body: nobody });
  expect(await send('DELETE', url)).toEqual({ status: 404, body: nobody });
});

test('starts leads by hand once for a request', async () => {
  const { create, createList, send } = await openWorkspace();
  const { rowIds, sheetId } = await createList(['Ada', 'Bo', 'Cy']);
  const { url } = await create(describeWorkflow(byHand, [waitADay()]), { isOn: true });
  const start = { requestId: randomUUID(), sheetId, selection: { kind: 'rows', rowIds } };

  const first = await send('POST', `${url}/starts`, start);
  const second = await send('POST', `${url}/starts`, start);

  expect(first).toEqual({ status: 202, body: { started: 3, skipped: 0 } });
  expect(second).toEqual(first);
  const again = await send('POST', `${url}/starts`, { ...start, requestId: randomUUID() });
  expect(again.body).toEqual({ started: 0, skipped: 3 });
  expect(signals).toContain('automation-dispatcher');

  await send('PATCH', url, { enabled: false });
  const off = await send('POST', `${url}/starts`, { ...start, requestId: randomUUID() });
  expect(off).toMatchObject({ status: 409, body: { error: 'This workflow is off.' } });
  const other = await create(describeWorkflow(joins(sheetId), [waitADay()]), { isOn: true });
  expect(await send('POST', `${other.url}/starts`, start)).toMatchObject({
    status: 409,
    body: { error: "This workflow doesn't start by hand." },
  });
  await send('PATCH', url, { enabled: true });
  const many = Array.from({ length: 5000 }, () => randomUUID());
  const largest = { ...start, requestId: randomUUID(), selection: { kind: 'rows', rowIds: many } };
  expect((await send('POST', `${url}/starts`, largest)).body).toEqual({
    started: 0,
    skipped: 5000,
  });
});

test('starts every lead that a view of the list shows', async () => {
  const { create, createList, send } = await openWorkspace();
  const { rowIds, sheetId } = await createList(['Ada', 'Bo', 'Cy']);
  const { url } = await create(describeWorkflow(byHand, [waitADay()]), { isOn: true });
  const view = { search: '', filters: [], sort: null };
  const start = {
    requestId: randomUUID(),
    sheetId,
    selection: { kind: 'view', view, exceptRowIds: rowIds.slice(0, 1) },
  };

  const first = await send('POST', `${url}/starts`, start);

  expect(first).toEqual({ status: 202, body: { started: 2, skipped: 0 } });
  expect(await send('POST', `${url}/starts`, start)).toEqual(first);
  const nobodyElse = { ...start.selection, view: { ...view, search: 'nobody' } };
  const none = { ...start, requestId: randomUUID(), selection: nobodyElse };
  expect((await send('POST', `${url}/starts`, none)).body).toEqual({ started: 0, skipped: 0 });
});

test('refuses more leads at once than a workflow takes by hand', async () => {
  const { create, createList, send } = await openWorkspace();
  const { sheetId } = await createList(Array.from({ length: 5001 }, (_, index) => `Lead ${index}`));
  const { url } = await create(describeWorkflow(byHand, [waitADay()]), { isOn: true });
  const view = { search: '', filters: [], sort: null };

  expect(
    await send('POST', `${url}/starts`, {
      requestId: randomUUID(),
      sheetId,
      selection: { kind: 'view', view, exceptRowIds: [] },
    }),
  ).toMatchObject({ status: 400, body: { error: 'Select up to 5,000 leads at once.' } });
});

async function refuseOnce(at: Date) {
  while ((await deliverNextEvent(database, { at })).status !== 'none');
  for (const enrollmentId of await activateEnrollments(database, { at, limit: 100 })) {
    const step = await openStep(database, { enrollmentId, at, platformsSetUp: [] });
    if (step.kind !== 'send') {
      continue;
    }
    const { stepResultId } = step;
    const claimed = await claimSend(database, {
      stepResultId,
      at,
      platformsSetUp: [],
      canSign: true,
    });
    if (claimed.kind === 'send') {
      const verdict = {
        kind: 'fail',
        code: 'address_refused',
        detail: { httpStatus: 410 },
      } as const;
      const answer = { status: 'refused', verdict } as const;
      await saveSend(database, { stepResultId, sendId: claimed.sendId, at, answer });
    }
  }
}

test('shows who failed at a step, and sends them again once', async () => {
  const { create, createList, send } = await openWorkspace();
  const { rowIds, sheetId } = await createList(['Ada', 'Bo']);
  const step = callWebhook();
  const { url } = await create(describeWorkflow(byHand, [step]), { isOn: true });
  await send('POST', `${url}/starts`, {
    requestId: randomUUID(),
    sheetId,
    selection: { kind: 'rows', rowIds },
  });
  await refuseOnce(new Date());
  const stepUrl = `${url}/steps/${step.id}`;

  const failures = workflowFailuresSchema.parse((await send('GET', `${stepUrl}/failures`)).body);
  expect(failures).toMatchObject({
    reached: 2,
    failed: 2,
    reasons: [{ code: 'address_refused', detail: { httpStatus: 410 }, count: 2 }],
  });
  expect(failures.leads.map(({ name }) => name).toSorted()).toEqual(['Ada', 'Bo']);
  expect((await send('GET', url)).body).toMatchObject({ state: { kind: 'failed' } });

  const old = await send('POST', `${stepUrl}/send-again`, { version: 9 });
  expect(old).toMatchObject({
    status: 409,
    body: { error: 'Someone else saved this workflow first.' },
  });
  const gone = await send('POST', `${url}/steps/${randomUUID()}/send-again`, { version: 1 });
  expect(gone).toMatchObject({
    status: 409,
    body: { error: 'This step is no longer in the workflow.' },
  });
  signals.length = 0;
  const again = await Promise.all([
    send('POST', `${stepUrl}/send-again`, { version: 1 }),
    send('POST', `${stepUrl}/send-again`, { version: 1 }),
  ]);
  expect(again.map(({ status }) => status)).toEqual([202, 202]);
  expect(again.map(({ body }) => body)).toContainEqual({ sent: 2, skipped: 0 });
  expect(again.map(({ body }) => body)).toContainEqual({ sent: 0, skipped: 0 });
  expect(signals).toContain('automation-dispatcher');
});

test('shows nothing of another workspace on any route', async () => {
  const owner = await openWorkspace();
  const stranger = await openWorkspace();
  const { rowIds, sheetId } = await owner.createList(['Ada']);
  const step = waitADay();
  const definition = describeWorkflow(byHand, [step]);
  const { id, url } = await owner.create(definition, { isOn: true });
  const requests = [
    ['GET', url],
    ['PUT', url, { baseVersion: 1, definition }],
    ['PATCH', url, { name: 'Mine' }],
    ['PATCH', url, { enabled: false }],
    ['DELETE', url],
    ['GET', `${url}/steps/${step.id}/failures`],
    ['POST', `${url}/steps/${step.id}/send-again`, { version: 1 }],
    [
      'POST',
      `${url}/starts`,
      { requestId: randomUUID(), sheetId, selection: { kind: 'rows', rowIds } },
    ],
    ['GET', '/workflows/not-an-id'],
  ] as const;
  for (const [method, path, body] of requests) {
    expect(await stranger.send(method, path, body)).toEqual({ status: 404, body: nobody });
  }
  const taken = await stranger.send('POST', '/workflows', {
    requestId: id,
    name: 'Mine',
    definition,
  });
  expect(taken.status).toBe(409);
  expect((await stranger.send('GET', '/workflows')).body).toMatchObject({ total: 0 });
  expect((await owner.send('GET', url)).body).toMatchObject({ name: 'Welcome', enabled: true });
  expect(signals).toEqual([]);
});
