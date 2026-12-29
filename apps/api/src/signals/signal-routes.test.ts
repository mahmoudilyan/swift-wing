import { randomUUID } from 'node:crypto';
import {
  deliverNextEvent,
  findWorkflow,
  recordVisitHits,
  storeVisit,
  switchTrackedSignal,
} from '@swift-wing/database';
import {
  createdSignalSchema,
  offeredSignalKinds,
  signalFeedSchema,
  signalHitDetailSchema,
  signalOptionsSchema,
  signalPreviewSchema,
} from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { z } from 'zod';
import { openSignalsApi } from '../../tests/open-signals-api.ts';

const { database, openWorkspace, signals } = await openSignalsApi();
const webhook = { type: 'call_webhook', url: 'https://hooks.example.com/in' };
const refusalSchema = z.object({ error: z.string(), code: z.string().optional() });

async function visit(place: { workspaceId: string; siteId: string }, email: string) {
  const at = new Date();
  await storeVisit(database, {
    ...{ ...place, visitorId: randomUUID(), at },
    events: [{ id: randomUUID(), kind: 'form', path: '/contact', email }],
  });
  await recordVisitHits(database, { at: new Date(at.getTime() + 10 * 60_000), limit: 20 });
}

test('a signal is made, changed, switched and deleted together with its workflow', async () => {
  const { create, describe, readTracked, send, workspaceId } = await openWorkspace();
  const made = await create({ actions: [webhook] });
  expect(made.status).toBe(201);
  const { id } = createdSignalSchema.parse(made.body);

  const [tracked] = (await readTracked()).signals;
  expect(tracked).toMatchObject({
    ...{ id, name: 'Sent a form', enabled: true, isDetached: false, listName: 'Freight buyers' },
    ...{ actions: [webhook], check: { state: 'waiting_for_script' } },
    workflow: { name: 'Sent a form', enabled: true },
  });
  const workflow = { workspaceId, workflowId: tracked?.workflow?.id ?? '' };

  const change = describe({ name: 'Any form', actions: [webhook, { type: 'find_phone' }] });
  expect((await send('PATCH', `/signals/${id}`, change)).status).toBe(204);
  expect(await findWorkflow(database, workflow)).toMatchObject({
    ...{ name: 'Any form', enabled: true },
    definition: { steps: [{ type: 'call_webhook' }, { type: 'find' }] },
  });

  expect((await send('POST', `/signals/${id}/switch`, { enabled: false })).status).toBe(204);
  expect((await readTracked()).signals[0]).toMatchObject({
    ...{ enabled: false, check: { state: 'off' }, workflow: { enabled: false } },
  });
  expect((await send('DELETE', `/signals/${id}`)).status).toBe(204);
  expect((await readTracked()).signals).toEqual([]);
  expect((await send('DELETE', `/signals/${id}`)).status).toBe(404);
  expect((await send('GET', '/workflows')).body).toMatchObject({ total: 1, inUse: 0 });
});

test('says plainly why a signal cannot be made', async () => {
  const { create, describe, send } = await openWorkspace();
  const refuse = async (change: object) => {
    const { body, status } = await create(change);
    return [status, refusalSchema.parse(body).error];
  };
  expect(await refuse({ sheetId: randomUUID() })).toEqual([
    ...[422, 'This list was deleted. Choose another.'],
  ]);
  const settings = { kind: 'form_sent', siteId: randomUUID(), pathContains: '' };
  expect(await refuse({ settings })).toEqual([422, 'This website was deleted. Choose another.']);
  const channel = { id: 'C1', name: 'sales' };
  expect((await refuse({ actions: [{ type: 'post_to_slack', channel }] })).at(0)).toBe(422);
  expect(await refuse({ actions: [webhook, webhook] })).toEqual([
    ...[400, 'The request is not valid.'],
  ]);

  const { id } = createdSignalSchema.parse((await create()).body);
  const { sheetId } = describe();
  const other = describe({
    settings: { kind: 'technology_changed', sheetId, technologies: ['zid'], change: 'any' },
  });
  expect(await send('PATCH', `/signals/${id}`, other)).toMatchObject({
    ...{ status: 409, body: { code: 'other_kind' } },
  });
  expect((await send('PATCH', '/signals/none', describe())).status).toBe(404);
});

test('a meeting is refused until it is offered', async () => {
  const { create, describe, readTracked, send } = await openWorkspace();
  const settings = { kind: 'meeting', change: 'booked' };
  const { id } = createdSignalSchema.parse((await create()).body);
  const signal = describe({ settings });
  const refused = { status: 422, body: { code: 'not_offered' } };
  expect(await create({ settings })).toMatchObject(refused);
  expect(await send('PATCH', `/signals/${id}`, signal)).toMatchObject(refused);
  expect(await send('POST', '/signals/preview', signal)).toMatchObject(refused);
  expect((await readTracked()).signals).toHaveLength(1);
});

test('a hiring signal is made with its words, its list and its limit', async () => {
  const { create, describe, listId, readTracked, send } = await openWorkspace();
  const settings = {
    kind: 'job_posted',
    sheetId: listId,
    words: ['Head of sales'],
    lookIn: 'post',
  };
  expect((await create({ settings: { ...settings, words: [] } })).status).toBe(400);
  expect((await create({ settings: { ...settings, words: ['--'] } })).status).toBe(400);
  expect((await create({ settings })).status).toBe(201);
  expect((await readTracked()).signals).toMatchObject([
    {
      ...{ kind: 'job_posted', settings, creditsPerMonth: 100, creditMicros: 0 },
      check: { state: 'watching', checkedAt: null },
    },
  ]);
  const preview = await send('POST', '/signals/preview', describe({ settings }));
  expect(preview).toMatchObject({ status: 200, body: { companyCount: 0 } });
});

test('a signal about rounds is made with its amount, its list and its limit', async () => {
  const { create, describe, listId, readTracked, send } = await openWorkspace();
  const settings = { kind: 'funding_raised', sheetId: listId, amountFrom: 5_000_000 };
  expect((await create({ settings: { ...settings, amountFrom: 0 } })).status).toBe(400);
  expect((await create({ settings, creditsPerMonth: 9 })).status).toBe(400);
  expect((await create({ settings, creditsPerMonth: 30 })).status).toBe(201);
  expect((await create({ settings: { ...settings, amountFrom: null } })).status).toBe(201);
  const { signals: tracked } = await readTracked();
  expect(tracked).toHaveLength(2);
  expect(tracked).toContainEqual(
    expect.objectContaining({
      ...{ kind: 'funding_raised', settings, creditsPerMonth: 30, creditMicros: 0 },
      check: { state: 'checking', done: 0, total: 0 },
    }),
  );
  const preview = await send('POST', '/signals/preview', describe({ settings }));
  expect(preview).toMatchObject({ status: 200, body: { companyCount: 0 } });
});

test('a repeated request makes one signal', async () => {
  const { create, readTracked } = await openWorkspace();
  const requestId = randomUUID();
  const answers = await Promise.all([create({ requestId }), create({ requestId })]);
  expect(answers.map(({ body }) => body)).toEqual([{ id: requestId }, { id: requestId }]);
  expect((await readTracked()).signals).toHaveLength(1);
});

test('shows what happened, tells its story and takes back a wrong one', async () => {
  const { create, send, siteId, workspaceId } = await openWorkspace();
  await create({ actions: [webhook] });
  await visit({ workspaceId, siteId }, 'sara@noor.example');
  while ((await deliverNextEvent(database, { at: new Date() })).status !== 'none');

  const readFeed = async (query = '') =>
    signalFeedSchema.parse((await send('GET', `/signals${query}`)).body);
  const feed = await readFeed();
  expect(feed).toMatchObject({ total: 1, matching: 1, thisMonth: 1 });
  const [hit] = feed.hits;
  expect(hit).toMatchObject({
    company: { domain: 'noor.example' },
    outcome: { state: 'running', action: null },
    isNew: false,
  });
  expect((await readFeed('?view=held')).hits).toEqual([]);
  expect((await readFeed('?view=running,form&q=noor&page=2')).hits).toEqual([]);
  expect((await send('GET', '/signals?view=nothing')).status).toBe(400);

  const address = `/signals/hits/${hit?.id ?? ''}`;
  const readDetail = async () =>
    signalHitDetailSchema.parse((await send('GET', address)).body).hit.outcome;
  expect(await readDetail()).toMatchObject({ state: 'running' });
  signals.length = 0;
  expect((await send('POST', `${address}/wrong`)).status).toBe(204);
  expect(signals.length).toBeGreaterThan(0);
  expect(await readDetail()).toEqual({ state: 'wrong' });
  expect((await send('GET', `/signals/hits/${randomUUID()}`)).status).toBe(404);
});

test('marks what came in after the last look of a person', async () => {
  const { create, send, siteId, workspaceId } = await openWorkspace();
  await create();
  expect((await send('POST', '/signals/seen')).status).toBe(204);
  await visit({ workspaceId, siteId }, 'sara@noor.example');
  const { hits } = signalFeedSchema.parse((await send('GET', '/signals')).body);
  expect(hits.map(({ isNew }) => isNew)).toEqual([true]);
});

test('offers choices, and previews without keeping anything', async () => {
  const { describe, readTracked, send, siteId, workspaceId } = await openWorkspace();
  const options = signalOptionsSchema.parse((await send('GET', '/signals/options')).body);
  expect(options.sites).toMatchObject([{ id: siteId }]);
  expect(options.lists).toMatchObject([{ name: 'Freight buyers' }]);
  expect(options.kinds.map(({ kind }) => kind)).toEqual(offeredSignalKinds);

  await visit({ workspaceId, siteId }, 'sara@noor.example');
  const answer = await send('POST', '/signals/preview', describe());
  expect(signalPreviewSchema.parse(answer.body)).toMatchObject({
    ...{ companyCount: 1, companies: [{ domain: 'noor.example', heldFor: null }] },
  });
  expect((await readTracked()).signals).toEqual([]);
  expect((await send('GET', '/signals')).body).toMatchObject({ total: 0 });
});

test('a signal whose steps are incomplete is not switched on', async () => {
  const { connect, create, readTracked, send, workspaceId } = await openWorkspace();
  await connect('slack');
  const channel = { id: 'C1', name: 'sales' };
  const { id } = createdSignalSchema.parse(
    (await create({ actions: [{ type: 'post_to_slack', channel }] })).body,
  );
  await send('POST', `/signals/${id}/switch`, { enabled: false });
  for (const table of ['connection_sign_ins', 'connections']) {
    await database.$client.query(`delete from ${table} where workspace_id = $1`, [workspaceId]);
  }

  const refused = await send('POST', `/signals/${id}/switch`, { enabled: true });
  expect(refused.status).toBe(422);
  expect(refusalSchema.parse(refused.body).error).toMatch(/Slack/);
  expect((await readTracked()).signals[0]?.enabled).toBe(false);
  expect(
    await switchTrackedSignal(database, {
      ...{ workspaceId, signalId: id, enabled: false, findProblems: () => [] },
    }),
  ).toEqual({ status: 'switched', enabled: false });
});
