import { claimDataSource } from '@swift-wing/database';
import { createFakeTreg } from '@swift-wing/enrichment/fake-treg';
import { createTregClient, tokenFingerprint } from '@swift-wing/enrichment/treg';
import { beforeEach, expect, test, vi } from 'vitest';
import { createAreaContext } from '../../tests/area-context.ts';
import { findPaidTwice, people, sumCosts } from '../../tests/run-examples.ts';
import { openRunFixture } from '../../tests/run-fixture.ts';
import type { AreaContext, DataSource } from '../areas/area-activities.ts';
import { createRunsActivities } from '../areas/runs-activities.ts';
import type { RunInput } from './run-steps.ts';

const minuteMs = 60_000;
const fixture = await openRunFixture();
const { createList, database, readRun, runToRest, withWorker } = fixture;

beforeEach(async () => {
  await claimDataSource(database, { mode: 'sample', at: new Date() });
});

const outages = {
  'the balance is empty': { kind: 'refusal', status: 402, code: 'insufficient_balance' },
  'no provider answers': {
    kind: 'refusal',
    status: 503,
    code: 'provider_capacity_unavailable',
  },
} as const;

type Outage = (typeof outages)[keyof typeof outages];

function openSource(outage: Outage | null) {
  const fake = createFakeTreg();
  fake.interrupt(outage);
  const treg = createTregClient({
    url: 'https://treg.example',
    token: 'sample',
    fetch: fake.handle,
    now: () => new Date(),
    log: () => undefined,
  });
  return {
    fake,
    source: { mode: 'sample', treg, tokenFingerprint: tokenFingerprint('sample') },
  } as const;
}

function openRetries(dataSource: DataSource) {
  const clock = { aheadMs: 0 };
  const log = vi.fn<AreaContext['log']>();
  const signalWithStart = vi.fn().mockResolvedValue(true);
  const { maintenance } = createRunsActivities(
    createAreaContext({
      database,
      dataSource,
      log,
      signalWithStart,
      now: () => new Date(Date.now() + clock.aheadMs),
    }),
  );
  return {
    log,
    signalWithStart,
    retryAfter: async (minutes: number) => {
      clock.aheadMs += minutes * minuteMs;
      await maintenance?.['retryPausedRuns']?.();
    },
  };
}

test('goes on by itself after an outage that cost nothing and got one request per try', async () => {
  const { fake, source } = openSource(outages['the balance is empty']);
  const { log, retryAfter, signalWithStart } = openRetries(source);
  const list = await createList({ leads: people(30) });
  const run = await list.startRun();
  const isPaused = { status: 'paused', pauseReason: 'service_unavailable', spentMicros: 0 };

  await withWorker({ source }, async () => {
    expect((await runToRest(run)).run).toMatchObject(isPaused);

    for (const minutes of [0, 2, 4]) {
      const callsBefore = fake.calls.length;
      await retryAfter(minutes);
      expect((await runToRest(run)).run).toMatchObject(isPaused);
      expect(fake.calls).toHaveLength(callsBefore + 1);
      await retryAfter(1);
      expect((await readRun(run)).run).toMatchObject(isPaused);
    }
    expect(signalWithStart).toHaveBeenCalledTimes(3);
    expect(signalWithStart).toHaveBeenCalledWith(
      'enrichmentRun',
      expect.objectContaining({ workflowId: `enrichment-run-${run.runId}` }),
    );
    expect(log).toHaveBeenCalledWith('info', expect.any(String), { count: 1 });

    expect(sumCosts(fake)).toBe(0);

    fake.interrupt(null);
    await retryAfter(30);
    const { counts, run: finished } = await runToRest(run);
    expect(finished).toMatchObject({ status: 'finished', spentMicros: sumCosts(fake) });
    expect(counts).toMatchObject({ queued: 0, running: 0, error: 0 });
  });
  expect(findPaidTwice(fake)).toEqual([]);
});

test.each([
  ['the balance is empty', 1],
  ['no provider answers', 4],
] as const)('loses no lead while %s, however often it tries', async (name, requestsPerTry) => {
  const { fake, source } = openSource(outages[name]);
  const { retryAfter } = openRetries(source);
  const run = await (await createList({ leads: people(40) })).startRun();
  const untouched = { queued: 40, running: 0, found: 0, not_found: 0, error: 0, skipped: 0 };

  await withWorker({ source }, async () => {
    const paused = await runToRest(run);
    expect(paused.run).toMatchObject({ status: 'paused', spentMicros: 0 });
    expect(paused.counts).toMatchObject(untouched);
    for (const minutes of [0, 2, 4, 8]) {
      const callsBefore = fake.calls.length;
      await retryAfter(minutes);
      const { counts, run: state } = await runToRest(run);
      expect(state).toMatchObject({ status: 'paused', pauseReason: 'service_unavailable' });
      expect(counts).toMatchObject(untouched);
      expect(fake.calls).toHaveLength(callsBefore + requestsPerTry);
    }

    fake.interrupt(null);
    await retryAfter(30);
    const { counts, run: finished } = await runToRest(run);
    expect(finished).toMatchObject({ status: 'finished', spentMicros: sumCosts(fake) });
    expect(counts).toMatchObject({ queued: 0, running: 0, error: 0, skipped: 0 });
  });
  expect(findPaidTwice(fake)).toEqual([]);
});

test('keeps a lead that one provider had answered before the others went away', async () => {
  const { fake, source } = openSource(null);
  const { retryAfter } = openRetries(source);
  fake.script('trykitt.people.email.find', [outages['the balance is empty']]);
  const run = await (await createList({ leads: [['Ada Byron', 'miss.example']] })).startRun();
  const isKept = { queued: 1, not_found: 0, error: 0 };

  await withWorker({ source }, async () => {
    expect((await runToRest(run)).counts).toMatchObject(isKept);
    fake.interrupt(outages['no provider answers']);
    for (const minutes of [0, 2, 4]) {
      await retryAfter(minutes);
      const { counts, run: state } = await runToRest(run);
      expect(state).toMatchObject({ status: 'paused', pauseReason: 'service_unavailable' });
      expect(counts).toMatchObject(isKept);
    }

    fake.interrupt(null);
    await retryAfter(30);
    const { run: finished } = await runToRest(run);
    expect(finished).toMatchObject({ status: 'finished', spentMicros: sumCosts(fake) });
  });
  const asked = new Set(fake.calls.map(({ endpointId }) => endpointId));
  expect(asked.size).toBe(4);
  expect(findPaidTwice(fake)).toEqual([]);
});

test('goes on with the providers that answer when others stay away', async () => {
  const { fake, source } = openSource(null);
  const { retryAfter } = openRetries(source);
  const away = Array.from({ length: 60 }, () => outages['no provider answers']);
  fake.script('trykitt.people.email.find', [outages['the balance is empty'], ...away]);
  fake.script('quickenrich.people.email.find', away);
  fake.script('tomba.people.email.find', away);
  const run = await (await createList({ leads: people(40, () => 'miss.example') })).startRun();

  await withWorker({ source }, async () => {
    expect((await runToRest(run)).run).toMatchObject({ status: 'paused' });
    await retryAfter(0);
    const { counts, run: finished } = await runToRest(run);
    expect(finished).toMatchObject({ status: 'finished' });
    expect(counts).toMatchObject({ queued: 0, not_found: 40, error: 0 });
  });
});

test('waits when nobody can find the domain of a company', async () => {
  const { fake, source } = openSource(null);
  const { retryAfter } = openRetries(source);
  fake.interrupt(outages['the balance is empty']);
  const run = await (
    await createList({ leads: people(3, (index) => `Acme ${String(index)}`) })
  ).startRun();

  await withWorker({ source }, async () => {
    expect((await runToRest(run)).run).toMatchObject({ status: 'paused' });
    fake.interrupt(outages['no provider answers']);
    await retryAfter(0);
    const { counts, run: state } = await runToRest(run);
    expect(state).toMatchObject({ status: 'paused', pauseReason: 'service_unavailable' });
    expect(counts).toMatchObject({ queued: 3, skipped: 0, error: 0 });

    fake.interrupt(null);
    await retryAfter(30);
    const { counts: finalCounts } = await runToRest(run);
    expect(finalCounts).toMatchObject({ queued: 0, skipped: 0, error: 0 });
  });
});

test('lets every other run go on after the first answer', async () => {
  const { fake, source } = openSource(outages['the balance is empty']);
  const { retryAfter } = openRetries(source);
  const runs: RunInput[] = [];
  const startRun = async () => {
    runs.push(await (await createList({ leads: people(5) })).startRun());
  };
  const readStatuses = async () =>
    Promise.all(runs.map(async (run) => (await readRun(run)).run.status));
  const restAll = async () => {
    for (const [index, status] of (await readStatuses()).entries()) {
      const run = runs[index];
      if (status === 'starting' && run !== undefined) {
        await runToRest(run);
      }
    }
  };

  await withWorker({ source }, async () => {
    await startRun();
    await startRun();
    await restAll();
    for (const minutes of [0, 2, 4]) {
      await retryAfter(minutes);
      await restAll();
    }
    await startRun();
    await restAll();
    expect(await readStatuses()).toEqual(['paused', 'paused', 'paused']);

    fake.interrupt(null);
    await retryAfter(1);
    await restAll();
    expect(await readStatuses()).toEqual(['paused', 'paused', 'finished']);
    await retryAfter(1);
    await restAll();
    expect(await readStatuses()).toEqual(['finished', 'finished', 'finished']);
  });
  expect(findPaidTwice(fake)).toEqual([]);
});

test('tries nothing again while there is no source of data', () => {
  const listJobs = (dataSource: DataSource) =>
    Object.keys(createRunsActivities(createAreaContext({ dataSource })).maintenance ?? {});

  expect(listJobs({ mode: 'off' })).toEqual(['signalRuns']);
  expect(listJobs(openSource(outages['the balance is empty']).source)).toEqual([
    'signalRuns',
    'retryPausedRuns',
  ]);
});
