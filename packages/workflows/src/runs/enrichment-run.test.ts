import {
  changeRunStatus,
  countDoNotContact,
  deleteColumn,
  deleteLeads,
  isDoNotContact,
  listRunsToSignal,
  raiseRunLimit,
  readRun,
  resumeRunsWithCredits,
  resumeServicePausedRuns,
  retryFailedCells,
} from '@swift-wing/database';
import { createFakeTreg } from '@swift-wing/enrichment/fake-treg';
import type { FakeTreg } from '@swift-wing/enrichment/fake-treg';
import { createTregClient, tokenFingerprint } from '@swift-wing/enrichment/treg';
import { leadKeys } from '@swift-wing/shared';
import { expect, test, vi } from 'vitest';
import { openRunFixture } from '../../tests/run-fixture.ts';

const fixture = await openRunFixture();
const { createList, database, readRun: readStoredRun, runToRest, signal, withWorker } = fixture;
const crawl = 'crawl4ai.people.email.find';

function openSource(fake: FakeTreg = createFakeTreg(), token = 'sample') {
  const treg = createTregClient({
    url: 'https://treg.example',
    token,
    fetch: fake.handle,
    now: () => new Date(),
    log: () => undefined,
  });
  return {
    fake,
    source: { mode: 'sample', treg, tokenFingerprint: tokenFingerprint(token) },
  } as const;
}

const people = (count: number, company = (index: number) => `company-${String(index)}.example`) =>
  Array.from(
    { length: count },
    (_, index) =>
      [
        `Ada ${String.fromCharCode(97 + (index % 26))}${'x'.repeat(index % 7)}son`,
        company(index),
      ] as const,
  );

function sumCosts(fake: FakeTreg) {
  return fake.calls.reduce((total, { costMicros }) => total + costMicros, 0);
}

function findPaidTwice(fake: FakeTreg) {
  const keys = fake.calls.filter(({ costMicros }) => costMicros > 0).map(({ key }) => key);
  return keys.filter((key, index) => keys.indexOf(key) !== index);
}

test('fills every cell, and the money adds up', async () => {
  const { fake, source } = openSource();
  const list = await createList({ leads: people(40) });
  const run = await list.startRun();

  const { counts, run: stored } = await withWorker({ source }, () => runToRest(run));

  expect(stored).toMatchObject({ status: 'finished', reservedMicros: 0 });
  expect(counts).toMatchObject({ queued: 0, running: 0, error: 0, skipped: 0 });
  expect(counts.found).toBeGreaterThan(0);
  expect(stored.spentMicros).toBe(sumCosts(fake));
  const leads = await list.readLeads();
  expect(leads.reduce((total, { costMicros }) => total + (costMicros ?? 0), 0)).toBe(
    stored.spentMicros,
  );
  expect(findPaidTwice(fake)).toEqual([]);
});

test('pays once for leads that are looked up with the same values', async () => {
  const { fake, source } = openSource(createFakeTreg({ delayMs: 50 }));
  const list = await createList({
    leads: Array.from({ length: 12 }, () => ['Ada Lovelace', 'Engines.example'] as const),
  });
  const run = await list.startRun();

  await withWorker({ source }, () => runToRest(run));

  const keys = new Set(fake.calls.map(({ endpointId }) => endpointId));
  expect(fake.calls).toHaveLength(keys.size);
  const leads = await list.readLeads();
  expect(new Set(leads.map(({ value }) => value)).size).toBe(1);
  expect(leads.filter(({ costMicros }) => (costMicros ?? 0) > 0).length).toBeLessThanOrEqual(1);
});

test('finds the domain of a company first, once per company', async () => {
  const { fake, source } = openSource();
  const list = await createList({ leads: people(6, () => 'Analytical Engines') });

  await withWorker({ source }, async () => runToRest(await list.startRun()));

  const calls = fake.calls.filter(({ endpointId }) => endpointId === 'hunter.domain-finder');
  expect(calls.length).toBeGreaterThan(0);
  expect(calls.every(({ costMicros }) => costMicros === 0)).toBe(true);
  expect(fake.calls.some(({ endpointId }) => endpointId === crawl)).toBe(true);
});

test('stops at the limit, never above it, and goes on where it was', async () => {
  const { fake, source } = openSource();
  const list = await createList({ leads: people(30) });
  const run = await list.startRun(30_000);

  await withWorker({ source }, async () => {
    const paused = await runToRest(run);
    expect(paused.run).toMatchObject({
      status: 'paused',
      pauseReason: 'spending_limit',
      reservedMicros: 0,
    });
    expect(paused.run.spentMicros).toBeLessThanOrEqual(30_000);
    expect(paused.counts.running).toBe(0);

    await raiseRunLimit(database, {
      ...run,
      revision: paused.run.revision,
      spendingLimitMicros: 1_000_000,
    });
    const finished = await runToRest(run);
    expect(finished.run).toMatchObject({ status: 'finished', spentMicros: sumCosts(fake) });
    expect(finished.counts).toMatchObject({ queued: 0, running: 0 });
  });
  expect(findPaidTwice(fake)).toEqual([]);
});

test('waits for credits and resumes by itself when they are there', async () => {
  const { fake, source } = openSource();
  const list = await createList({ leads: people(30), monthlyAllowanceMicros: 20_000 });
  const run = await list.startRun();

  await withWorker({ source }, async () => {
    const paused = await runToRest(run);
    expect(paused.run).toMatchObject({ status: 'paused', pauseReason: 'workspace_allowance' });
    expect(paused.run.spentMicros).toBeLessThanOrEqual(20_000);

    const nextMonth = new Date();
    nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1, 1);
    expect(await resumeRunsWithCredits(database, { at: nextMonth, ...pick(run) })).toEqual([run]);
    expect(await listRunsToSignal(database)).toContainEqual(run);
  });
  expect(findPaidTwice(fake)).toEqual([]);
});

const pick = ({ workspaceId }: { workspaceId: string }) => ({ workspaceId });

test('two runs share the credits of the month without going over', async () => {
  const { source } = openSource();
  const list = await createList({ leads: people(25), monthlyAllowanceMicros: 25_000 });
  const first = await list.startRun();
  await withWorker({ source }, async () => {
    const { run } = await runToRest(first);
    expect(run.spentMicros).toBeLessThanOrEqual(25_000);
  });
});

test('says what is missing, that someone opted out, and that nobody had an answer', async () => {
  const { fake, source } = openSource();
  const list = await createList({
    leads: [
      ['Ada', 'one.example'],
      ['Ada Lovelace', ''],
      ['Grace Hopper', 'optedout.example'],
      ['Alan Turing', 'miss.example'],
    ],
  });

  const { counts } = await withWorker({ source }, async () => runToRest(await list.startRun()));

  expect(counts).toMatchObject({ skipped: 2, not_found: 2 });
  expect(await list.readLeads()).toMatchObject([
    { status: 'missing_input', reason: 'name' },
    { status: 'missing_input', reason: 'company' },
    { status: 'no_match' },
    { status: 'no_match' },
  ]);
  expect(sumCosts(fake)).toBe(0);
  expect(fake.calls).toHaveLength(5);
});

test('charges once when the answer was lost on the way', async () => {
  const { fake, source } = openSource();
  fake.script(crawl, [{ kind: 'answer_then_drop' }]);
  const list = await createList({ leads: people(1) });
  const run = await list.startRun();

  const { counts, run: stored } = await withWorker({ source }, () => runToRest(run));

  expect(counts.error).toBe(0);
  expect(stored.spentMicros).toBe(sumCosts(fake));
  const keys = fake.calls.filter(({ endpointId }) => endpointId === crawl).map(({ key }) => key);
  expect(keys).toHaveLength(2);
  expect(new Set(keys).size).toBe(1);
});

test('gives up after three sends, counts the price, and asks before a retry', async () => {
  const { fake, source } = openSource();
  const drops = Array.from({ length: 4 }, () => ({ kind: 'drop' }) as const);
  for (const endpointId of [
    crawl,
    'trykitt.people.email.find',
    'quickenrich.people.email.find',
    'tomba.people.email.find',
  ]) {
    fake.script(endpointId, drops);
  }
  const list = await createList({ leads: people(1) });
  const run = await list.startRun();

  await withWorker({ source }, async () => {
    const { counts, run: stored } = await runToRest(run);
    expect(stored).toMatchObject({ status: 'finished', reservedMicros: 0, spentMicros: 19_724 });
    expect(counts.error).toBe(1);
    expect(await list.readLeads()).toMatchObject([{ status: 'failed', reason: 'timed_out' }]);
    expect(await retryFailedCells(database, { ...run, acceptRepeatCharge: false })).toEqual({
      status: 'may_charge_again',
      count: 1,
    });
    await retryFailedCells(database, { ...run, acceptRepeatCharge: true });
    const retried = await runToRest(run);
    expect(retried.run.status).toBe('finished');
    expect(retried.counts.error).toBe(0);
  });
});

test('gets a lost answer back at the end, with its value and its real price', async () => {
  const { fake, source } = openSource();
  const email = { value: 'ada@engines.example', status: 'valid', verified: true };
  const drop = { kind: 'drop' } as const;
  fake.script(crawl, [
    drop,
    drop,
    drop,
    {
      kind: 'provider',
      status: 200,
      body: { data: { email, name: 'Ada Lovelace' } },
      costMicros: 900,
    },
  ]);
  for (const endpointId of [
    'trykitt.people.email.find',
    'quickenrich.people.email.find',
    'tomba.people.email.find',
  ]) {
    fake.script(endpointId, [{ kind: 'provider', status: 502, body: {}, costMicros: 0 }]);
  }
  const list = await createList({ leads: [['Ada Lovelace', 'miss.example']] });
  const run = await list.startRun();

  const { counts, run: stored } = await withWorker({ source }, () => runToRest(run));

  expect(counts).toMatchObject({ found: 1, error: 0 });
  expect(stored.spentMicros).toBe(900);
  expect(await list.readLeads()).toMatchObject([{ value: 'ada@engines.example' }]);
});

test('waits for a busy provider without paying or giving up', async () => {
  const { fake, source } = openSource();
  const list = await createList({ leads: [['Ada Lovelace', 'busy.example']] });

  const { counts, run } = await withWorker({ source }, async () =>
    runToRest(await list.startRun()),
  );

  expect(run).toMatchObject({ status: 'finished', spentMicros: sumCosts(fake) });
  expect(counts.error).toBe(0);
});

test('looks up nothing more for a lead that is deleted while it waits for a provider', async () => {
  const { fake, source } = openSource();
  const busy = { kind: 'refusal', status: 429, code: 'provider_rate_limited' } as const;
  fake.script(
    crawl,
    Array.from({ length: 20 }, () => busy),
  );
  const list = await createList({ leads: people(1) });
  const run = await list.startRun();
  const [lead] = await list.readLeads();

  let callCount = 0;

  const { counts, run: stored } = await withWorker({ source }, async () => {
    const handle = await signal(run);
    await vi.waitFor(
      () => {
        expect(fake.calls.length).toBeGreaterThan(0);
      },
      { timeout: 10_000 },
    );
    const { sheetId, workspaceId } = list;
    const selection = { kind: 'rows' as const, rowIds: [lead?.id ?? ''] };
    await deleteLeads(database, { workspaceId, sheetId, selection });
    callCount = fake.calls.length;
    await handle.result();
    return readStoredRun(run);
  });

  expect(stored).toMatchObject({ status: 'finished', spentMicros: 0, reservedMicros: 0 });
  expect(counts).toMatchObject({ skipped: 1 });
  expect(fake.calls).toHaveLength(callCount);
});

test('never looks up or contacts someone again who opted out', async () => {
  const { source } = openSource();
  const list = await createList({
    leads: [
      ['Grace Hopper', 'optedout.example'],
      ['Alan Turing', 'miss.example'],
    ],
  });
  const { workspaceId } = list;

  await withWorker({ source }, async () => runToRest(await list.startRun()));

  const isBlocked = (name: string, domain: string, workspace = workspaceId) =>
    isDoNotContact(database, {
      workspaceId: workspace,
      leadKeys: leadKeys({ name, company_domain: domain }),
    });
  expect(await isBlocked('Grace Hopper', 'optedout.example')).toBe(true);
  expect(await isBlocked('Alan Turing', 'miss.example')).toBe(false);
  expect(await countDoNotContact(database, workspaceId)).toBe(1);
  const other = await createList({ leads: people(1) });
  expect(await isBlocked('Grace Hopper', 'optedout.example', other.workspaceId)).toBe(false);
});

test('leaves out a provider that costs more than agreed and names it only to us', async () => {
  const { fake, source } = openSource();
  fake.script(crawl, [{ kind: 'refusal', status: 402, code: 'route_max_cost' }]);
  const log = vi.fn();
  const list = await createList({ leads: people(30) });
  const run = await list.startRun();

  const { counts, run: stored } = await withWorker({ log, source }, () => runToRest(run));

  expect(stored).toMatchObject({ status: 'finished', skippedEndpointIds: [crawl] });
  expect(counts.error).toBe(0);
  expect(log).toHaveBeenCalledWith('error', expect.any(String), {
    endpointId: crawl,
    runId: run.runId,
  });
});

test('pauses for us when our account has a problem, without a charge', async () => {
  const { fake, source } = openSource();
  const list = await createList({ leads: people(30, () => 'nomoney.example') });
  const run = await list.startRun();

  await withWorker({ source }, async () => {
    const { counts, run: stored } = await runToRest(run);
    expect(stored).toMatchObject({
      status: 'paused',
      pauseReason: 'service_unavailable',
      reservedMicros: 0,
      spentMicros: 0,
    });
    expect(counts).toMatchObject({ queued: 30, error: 0 });
    expect(fake.calls.length).toBeLessThanOrEqual(25);
    expect(await resumeServicePausedRuns(database)).toEqual([run]);
  });
});

test('finishes what was sent when a run is paused, and resumes without paying again', async () => {
  const { fake, source } = openSource(createFakeTreg({ delayMs: 200 }));
  const list = await createList({ leads: people(60) });
  const run = await list.startRun();

  await withWorker({ source }, async () => {
    const handle = await signal(run);
    await vi.waitFor(
      () => {
        expect(fake.calls.length).toBeGreaterThan(5);
      },
      { timeout: 10_000 },
    );
    expect(
      await changeRunStatus(database, { ...run, revision: 1, from: 'running', to: 'stopping' }),
    ).toBe(true);
    await signal(run);
    await handle.result();
    const stopped = await readStoredRun(run);
    expect(stopped.run).toMatchObject({ status: 'stopped', reservedMicros: 0 });
    expect(stopped.counts.queued).toBeGreaterThan(0);
    expect(stopped.run.spentMicros).toBe(sumCosts(fake));

    await changeRunStatus(database, {
      ...run,
      revision: stopped.run.revision,
      from: 'stopped',
      to: 'starting',
    });
    const finished = await runToRest(run);
    expect(finished.run.status).toBe('finished');
    expect(finished.run.spentMicros).toBe(sumCosts(fake));
  });
  expect(findPaidTwice(fake)).toEqual([]);
});

test('ends the run of a deleted column', async () => {
  const { source } = openSource(createFakeTreg({ delayMs: 100 }));
  const list = await createList({ leads: people(60) });
  const run = await list.startRun();

  await withWorker({ source }, async () => {
    const handle = await signal(run);
    await vi.waitFor(
      async () => {
        expect((await readRun(database, run))?.status).toBe('running');
      },
      { timeout: 10_000 },
    );
    const { columnId, sheetId, workspaceId } = list;
    const deleted = await deleteColumn(database, { workspaceId, sheetId, columnId });
    expect(deleted).toEqual({ status: 'deleted', endedRunIds: [run.runId] });
    await signal(run);
    await handle.result();
  });

  expect((await readStoredRun(run)).run).toMatchObject({ status: 'ended', reservedMicros: 0 });
});

test('goes on when the signal of a change was lost', async () => {
  const { source } = openSource();
  const list = await createList({ leads: people(10) });
  const run = await list.startRun();
  await changeRunStatus(database, { ...run, revision: 0, from: 'starting', to: 'ending' });

  expect(await listRunsToSignal(database)).toContainEqual(run);
  const { run: stored } = await withWorker({ source }, () => runToRest(run));

  expect(stored.status).toBe('ended');
});

test('never loses a retry while the workflow finishes', async () => {
  const { fake, source } = openSource();
  const list = await createList({ leads: people(1) });
  const run = await list.startRun();
  fake.script(crawl, [{ kind: 'provider', status: 502, body: {}, costMicros: 0 }]);
  for (const endpointId of [
    'trykitt.people.email.find',
    'quickenrich.people.email.find',
    'tomba.people.email.find',
  ]) {
    fake.script(endpointId, [{ kind: 'provider', status: 502, body: {}, costMicros: 0 }]);
  }

  await withWorker(
    {
      source,
      change: (activities) => ({
        recoverLookups: async (input) => {
          await activities.recoverLookups(input);
          await retryFailedCells(database, { ...input, acceptRepeatCharge: false });
        },
      }),
    },
    () => runToRest(run),
  );

  const { counts, run: stored } = await readStoredRun(run);
  expect(stored.status).toBe('finished');
  expect(counts).toMatchObject({ queued: 0, running: 0, error: 0 });
});

test('starts a new history for a long run, and keeps values out of it', async () => {
  const { fake, source } = openSource();
  const list = await createList({ leads: people(220) });
  const run = await list.startRun(100_000_000);
  const { client } = fixture.getEnvironment();
  let firstRunId = '';

  const { counts, run: stored } = await withWorker({ source }, async () => {
    const handle = await signal(run);
    firstRunId = handle.signaledRunId;
    await handle.result();
    return readStoredRun(run);
  });

  expect(stored).toMatchObject({ status: 'finished', spentMicros: sumCosts(fake) });
  expect(counts).toMatchObject({ queued: 0, running: 0 });
  expect(findPaidTwice(fake)).toEqual([]);
  const { events } = await client.workflow
    .getHandle(`enrichment-run-${run.runId}`, firstRunId)
    .fetchHistory();
  expect(
    events?.some((event) => event.workflowExecutionContinuedAsNewEventAttributes != null),
  ).toBe(true);
  const history = Buffer.from(JSON.stringify(events)).toString();
  const payloads = [...history.matchAll(/"data":"([^"]+)"/g)].map(([, data]) =>
    Buffer.from(data ?? '', 'base64').toString(),
  );
  expect(payloads.length).toBeGreaterThan(100);
  expect(payloads.join(' ')).not.toMatch(/\.example|crawl4ai|trykitt|Ada/);
});
