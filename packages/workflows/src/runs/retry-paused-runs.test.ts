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

function openSourceWithOutage() {
  const fake = createFakeTreg();
  fake.interrupt({ kind: 'refusal', status: 402, code: 'insufficient_balance' });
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
  const { fake, source } = openSourceWithOutage();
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

test('lets every other run go on after the first answer', async () => {
  const { fake, source } = openSourceWithOutage();
  const { retryAfter } = openRetries(source);
  const runs: RunInput[] = [];
  for (let index = 0; index < 3; index += 1) {
    runs.push(await (await createList({ leads: people(5) })).startRun());
  }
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
    await restAll();
    await retryAfter(0);
    await restAll();
    expect(await readStatuses()).toEqual(['paused', 'paused', 'paused']);

    fake.interrupt(null);
    await retryAfter(2);
    await restAll();
    expect(await readStatuses()).toEqual(['finished', 'paused', 'paused']);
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
  expect(listJobs(openSourceWithOutage().source)).toEqual(['signalRuns', 'retryPausedRuns']);
});
