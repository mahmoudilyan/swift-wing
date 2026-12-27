import { randomUUID } from 'node:crypto';
import { createDatabase } from '@swift-wing/database';
import { createFakeTreg } from '@swift-wing/enrichment/fake-treg';
import { createTregClient, tokenFingerprint } from '@swift-wing/enrichment/treg';
import { expect, test, vi } from 'vitest';
import { createAreaContext } from '../../tests/area-context.ts';
import { openTestDatabase } from '../../tests/run-fixture.ts';
import { createRunsActivities } from '../areas/runs-activities.ts';
import type { AreaContext, DataSource } from '../areas/area-activities.ts';
import { signalRun } from '../client/signal-run.ts';
import { createPriceCheck, createSpendCheck } from './check-treg-activities.ts';
import type { LookupContext } from './lookup-context.ts';

const database = await openTestDatabase();
const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);

function openSource(now = () => new Date()) {
  const fake = createFakeTreg({ now });
  const treg = createTregClient({
    url: 'https://treg.example',
    token: 'sample',
    organizationId: 'org_1',
    fetch: fake.handle,
    now,
    log: () => undefined,
  });
  return { fake, treg };
}

function createChecks(treg: LookupContext['source']['treg']) {
  const log = vi.fn<AreaContext['log']>();
  const source = { mode: 'live', treg, tokenFingerprint: tokenFingerprint('sample') } as const;
  const context = { database, log, now: () => new Date(), source };
  return { checkSpend: createSpendCheck(context), checkPrices: createPriceCheck(context), log };
}

test('signals a run by its ID and says nothing else about it', async () => {
  const signalWithStart = vi.fn().mockResolvedValue(true);
  const run = { workspaceId: randomUUID(), runId: randomUUID(), sheetName: 'Private' };

  expect(await signalRun(signalWithStart, run)).toBe(true);

  const { runId, workspaceId } = run;
  expect(signalWithStart).toHaveBeenCalledWith('enrichmentRun', {
    taskQueue: 'enrichment',
    workflowId: `enrichment-run-${runId}`,
    args: [{ workspaceId, runId }],
    signal: 'runChanged',
    signalArgs: [],
  });
});

test('reports a failing database instead of hiding it', async () => {
  const closed = createDatabase('postgres://127.0.0.1:1/unused', () => undefined);
  const { maintenance } = createRunsActivities(createAreaContext({ database: closed.database }));

  await expect(maintenance?.['signalRuns']?.()).rejects.toThrow();
  await closed.close();
});

test('checks treg every day only when the data is live', () => {
  const { treg } = openSource();
  const jobs = (dataSource: DataSource) => {
    const area = createRunsActivities(createAreaContext({ dataSource }));
    return {
      hasLookups: area.activities?.enrichment !== undefined,
      daily: Object.keys(area.purge ?? {}),
    };
  };

  expect(jobs({ mode: 'off' })).toEqual({ hasLookups: false, daily: [] });
  expect(jobs({ mode: 'sample', treg, tokenFingerprint: 'sample' })).toEqual({
    hasLookups: true,
    daily: [],
  });
  expect(jobs({ mode: 'live', treg, tokenFingerprint: 'live' })).toEqual({
    hasLookups: true,
    daily: ['checkTregSpend', 'checkTregPrices'],
  });
});

test('names a workspace whose spending at treg we do not know', async () => {
  const { treg } = openSource(() => yesterday);
  const workspaceId = randomUUID();
  const outcome = await treg.lookUp({
    workspaceId,
    lookupId: randomUUID(),
    endpointId: 'dropleads.people.enrich',
    inputs: { linkedin_url: 'https://www.linkedin.com/in/ada-lovelace' },
    maximumMicros: 3600,
  });
  const { checkSpend, log } = createChecks(treg);

  await checkSpend();

  expect(outcome.kind).toBe('found');
  expect(log).toHaveBeenCalledWith(
    'error',
    'treg and the database disagree about spending',
    expect.objectContaining({ workspaceId, reportedMicros: 3600, recordedMicros: 0 }),
  );
});

test('says when the report or a price cannot be read, and when a price changed', async () => {
  const { treg } = openSource();
  const { checkPrices, checkSpend, log } = createChecks({
    ...treg,
    readSpendByWorkspace: () => Promise.resolve(null),
    readPrice: (endpointId) =>
      endpointId === 'dropleads.people.search'
        ? Promise.resolve({ kind: 'unreadable' })
        : treg.readPrice(endpointId),
  });

  await checkSpend();
  await checkPrices();

  expect(log.mock.calls.map(([level, message]) => [level, message])).toEqual([
    ['warn', 'The spending at treg could not be read'],
    ['warn', 'The price of an endpoint is unreadable'],
  ]);

  const changed = createChecks({
    ...treg,
    readPrice: () =>
      Promise.resolve({
        kind: 'price',
        priceMicros: 1,
        isBlocked: false,
        isSuperseded: false,
        isSynchronous: true,
      }),
  });
  await changed.checkPrices();
  expect(changed.log).toHaveBeenCalledTimes(13);
});
