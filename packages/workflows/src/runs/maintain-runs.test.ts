import { randomUUID } from 'node:crypto';
import {
  createDatabase,
  ensureWorkspace,
  reserveSourceCall,
  saveCompanyCount,
  saveCompanySearch,
  settleSourceCall,
} from '@swift-wing/database';
import { createFakeTreg } from '@swift-wing/enrichment/fake-treg';
import { createTregClient, signalChecksTag, tokenFingerprint } from '@swift-wing/enrichment/treg';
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

function createChecks(treg: LookupContext['source']['treg'], now = () => new Date()) {
  const log = vi.fn<AreaContext['log']>();
  const source = { mode: 'live', treg, tokenFingerprint: tokenFingerprint('sample') } as const;
  const context = { database, log, now, source };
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
    output: 'job_title',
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

test('knows what the searches for companies cost', async () => {
  const { treg } = openSource();
  const workspaceId = await ensureWorkspace(database, {
    clerkOrganizationId: `org_${randomUUID()}`,
    monthlyAllowanceMicros: null,
  });
  const saved = await saveCompanySearch(database, {
    workspaceId,
    query: {
      technologies: ['zid'],
      without: [],
      match: 'any',
      countries: [],
      includeUnknownCountry: true,
      seenWithinDays: 365,
      contact: 'any',
      needsProducts: false,
    },
  });
  if (saved.status !== 'saved') {
    throw new Error(saved.status);
  }
  const outcome = await treg.searchCompanies({
    workspaceId,
    filters: {
      terms: ['media.zid.store'],
      mode: 'entry',
      conditions: [['last_visited', '>', '2020-01-01 00:00:00 +00:00']],
    },
    cursor: null,
    seenBefore: 0,
    limit: 10,
    purpose: 'preview',
    idempotencyKey: randomUUID(),
  });
  const costMicros = outcome.kind === 'found' ? outcome.charge.micros : 0;
  const { attempt, queryHash, searchId } = saved;
  await saveCompanyCount(database, {
    attempt,
    queryHash,
    searchId,
    matchCount: 10,
    unknownCountryCount: 0,
    isExact: true,
    companies: [],
    costMicros,
  });
  const { checkSpend, log } = createChecks(treg, () => new Date(Date.now() + 86_400_000));

  await checkSpend();

  expect(costMicros).toBe(24_000);
  expect(
    log.mock.calls.filter(([, , details]) => details?.['workspaceId'] === workspaceId),
  ).toEqual([]);
});

test('takes the checks of signals for our own cost, not for that of a workspace', async () => {
  const { treg } = openSource();
  const askWith = (costMicros: number | null) =>
    reserveSourceCall(database, {
      ...{ source: 'job_posts', micros: 4000, limitMicros: 1_000_000, at: new Date() },
    }).then(async (reserved) => {
      const callId = reserved.status === 'reserved' ? reserved.callId : '';
      await settleSourceCall(database, { callId, costMicros, at: new Date() });
    });
  await askWith(3600);
  const outcome = await treg.lookUp({
    workspaceId: signalChecksTag,
    lookupId: randomUUID(),
    endpointId: 'dropleads.people.enrich',
    output: 'job_title',
    inputs: { linkedin_url: 'https://www.linkedin.com/in/ada-lovelace' },
    maximumMicros: 3600,
  });
  const readAlarms = async () => {
    const { checkSpend, log } = createChecks(treg, () => new Date(Date.now() + 86_400_000));
    await checkSpend();
    return log.mock.calls.filter(
      ([, , details]) =>
        details?.['workspaceId'] === signalChecksTag || details?.['untaggedMicros'] !== undefined,
    );
  };

  expect(outcome.kind).toBe('found');
  expect(await readAlarms()).toEqual([]);
  await askWith(5000);
  expect(await readAlarms()).toMatchObject([
    ['error', 'treg and the database disagree about spending', { recordedMicros: 8600 }],
  ]);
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
  expect(changed.log).toHaveBeenCalledTimes(21);
});
