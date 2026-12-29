import { randomBytes } from 'node:crypto';
import type { SignalSettings, WorkflowStep } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import {
  claimDigest,
  claimSend,
  closeDigest,
  listIntegrationActivity,
  listIntegrationSites,
  listIntegrationUses,
  saveDigest,
  saveSend,
} from '../src/index.ts';
import { audienceSyncs, connections, sites, trackedSignals } from '../src/schema/index.ts';
import { createAudience, newConnection } from './audience-fixture.ts';
import {
  createAutomation,
  define,
  deliverEvents,
  everyPlatform,
  joinList,
  make,
  openSteps,
} from './automation-fixture.ts';
import { openCalendly } from './calendly-fixture.ts';
import { createLeadList, createWorkspace } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';
import { inMinutes, openSignalWorld, start } from './signal-world.ts';

const database = await openTestDatabase();
const hourMs = 60 * 60_000;

async function openPlace() {
  const workspaceId = await createWorkspace(database);
  const list = await createLeadList(database, {
    workspaceId,
    name: 'Shops',
    leads: [
      { name: 'Ada', company: 'One' },
      { name: 'Ben', company: 'Two' },
    ],
  });
  for (const platform of ['hubspot', 'slack'] as const) {
    await database
      .insert(connections)
      .values({ ...newConnection(workspaceId), platform, externalAccountId: platform });
  }
  const { sheetId } = list;
  const add = (name: string, steps: WorkflowStep[]) =>
    createAutomation(database, {
      workspaceId,
      name,
      definition: define({ type: 'lead_joins_list', sheetId }, steps),
    });
  return { workspaceId, sheetId, list, add };
}

test('names the workflows, signals and audiences that use each integration', async () => {
  const { add, sheetId, workspaceId } = await openPlace();
  const stranger = await openPlace();
  await stranger.add('Of a stranger', [make.webhook('https://hooks.example.com/strange')]);
  const branch = await add('Branches', [
    make.ifElse([make.rule()], [make.hubspot(), make.webhook()], [make.hubspot(), make.webhook()]),
  ]);
  const owned = await add('Hidden name', [make.slack(), make.webhook('https://b.example.com/in')]);
  const detached = await add('Edited by hand', [make.slack()]);
  const settings: SignalSettings = {
    kind: 'technology_changed',
    sheetId,
    technologies: ['shopify'],
    change: 'started',
  };
  const signal = { workspaceId, sheetId, settings, createdBy: 'user_1' };
  const [saved] = await database
    .insert(trackedSignals)
    .values([
      { ...signal, kind: 'technology_changed', name: 'Shopify', workflowId: owned.workflowId },
      {
        ...signal,
        kind: 'technology_changed',
        name: 'Detached',
        workflowId: detached.workflowId,
        detachedAt: new Date(),
      },
    ])
    .returning({ id: trackedSignals.id });
  const { audienceId } = await createAudience(database, workspaceId, sheetId);
  const { addressCount, uses } = await listIntegrationUses(database, { workspaceId });
  expect(addressCount).toBe(2);
  expect(uses.map(({ id, integration, kind, name }) => [integration, kind, name, id])).toEqual(
    expect.arrayContaining([
      ['linkedin', 'audience', expect.stringContaining('Buyers'), audienceId],
      ['slack', 'signal', 'Shopify', saved?.id],
      ['webhook', 'signal', 'Shopify', saved?.id],
      ['hubspot', 'workflow', 'Branches', branch.workflowId],
      ['webhook', 'workflow', 'Branches', branch.workflowId],
      ['slack', 'workflow', 'Edited by hand', detached.workflowId],
    ]),
  );
  expect(uses).toHaveLength(6);
});

test('counts what was sent and what stopped, and nothing older', async () => {
  const { add, list, sheetId, workspaceId } = await openPlace();
  const at = new Date();
  const options = { at, platformsSetUp: everyPlatform, canSign: true };
  const hook = await add('Hook', [make.webhook()]);
  const digest = await add('Digest', [make.slack('group')]);
  await joinList(database, list);
  await deliverEvents(database);
  for (const [index, step] of (await openSteps(database, hook.workflowId)).entries()) {
    if (step.kind !== 'send') {
      throw new Error('The step does not send');
    }
    const { stepResultId } = step;
    const claimed = await claimSend(database, { ...options, stepResultId });
    if (claimed.kind !== 'send') {
      throw new Error('The send was not claimed');
    }
    await saveSend(database, {
      at,
      stepResultId,
      sendId: claimed.sendId,
      answer:
        index === 0
          ? { status: 'sent', verdict: { kind: 'pass', outcome: 'sent' } }
          : { status: 'refused', verdict: { kind: 'fail', code: 'address_refused' } },
    });
  }
  const [waiting] = await openSteps(database, digest.workflowId);
  if (waiting?.kind !== 'wait' || waiting.digestId === undefined) {
    throw new Error('The leads were not collected');
  }
  const { digestId } = waiting;
  await closeDigest(database, { digestId, at: new Date(at.getTime() + hourMs) });
  const claimed = await claimDigest(database, { digestId, at, platformsSetUp: everyPlatform });
  if (claimed.kind !== 'send') {
    throw new Error('The digest was not claimed');
  }
  await saveDigest(database, {
    at,
    digestId,
    sendId: claimed.sendId,
    answer: { status: 'sent', verdict: { kind: 'pass', outcome: 'sent' } },
  });
  const { targetId } = await createAudience(database, workspaceId, sheetId);
  await database.insert(audienceSyncs).values([
    {
      targetId,
      kind: 'daily',
      revision: 1,
      status: 'finished',
      addedCount: 40,
      startedAt: at,
      finishedAt: at,
    },
  ]);
  const since = new Date(at.getTime() - hourMs);
  const lastSentAt = at.toISOString();
  expect(await listIntegrationActivity(database, { workspaceId, since })).toEqual([
    { integration: 'linkedin', sent: 40, failed: 0, lastSentAt },
    { integration: 'slack', sent: 1, failed: 0, lastSentAt },
    { integration: 'webhook', sent: 1, failed: 1, lastSentAt },
  ]);
  const later = new Date(at.getTime() + hourMs);
  expect(await listIntegrationActivity(database, { workspaceId, since: later })).toEqual([]);
});

test('names the running meeting signals under Calendly and counts what it sent', async () => {
  const world = await openSignalWorld(database);
  const { workspaceId } = world;
  const calendly = await openCalendly(database, workspaceId);
  const settings: SignalSettings = { kind: 'meeting', change: 'any' };
  const { signalId } = await world.track(settings, { name: 'Meetings' });
  await world.track(settings, { name: 'Switched off', enabledSince: null });
  await calendly.hear({}, {});
  const { uses } = await listIntegrationUses(database, { workspaceId });
  expect(uses.filter(({ integration }) => integration === 'calendly')).toEqual([
    { integration: 'calendly', kind: 'signal', id: signalId, name: 'Meetings' },
  ]);
  const read = (since: Date) => listIntegrationActivity(database, { workspaceId, since });
  expect(await read(start)).toEqual([
    { integration: 'calendly', sent: 2, failed: 0, lastSentAt: start.toISOString() },
  ]);
  expect(await read(inMinutes(1))).toEqual([]);
});

test('names the websites of this workspace that are still there', async () => {
  const workspaceId = await createWorkspace(database);
  const strangerId = await createWorkspace(database);
  const lastVisitAt = new Date();
  const site = (domain: string, change = {}) => ({
    workspaceId,
    domain,
    publicKey: `sw_${randomBytes(12).toString('hex')}`,
    createdBy: 'user_1',
    ...change,
  });
  await database
    .insert(sites)
    .values([
      site('shop.example.com', { lastVisitAt }),
      site('docs.example.com'),
      site('gone.example.com', { deletedAt: new Date() }),
      site('strange.example.com', { workspaceId: strangerId }),
    ]);
  expect(await listIntegrationSites(database, { workspaceId })).toMatchObject([
    { domain: 'docs.example.com', lastVisitAt: null },
    { domain: 'shop.example.com', lastVisitAt: lastVisitAt.toISOString() },
  ]);
});
