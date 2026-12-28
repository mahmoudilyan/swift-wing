import { createFakeTreg } from '@swift-wing/enrichment/fake-treg';
import { createTregClient, tokenFingerprint } from '@swift-wing/enrichment/treg';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { expect, test } from 'vitest';
import { findPaidTwice, people, sumCosts } from '../../tests/run-examples.ts';
import { openRunFixture } from '../../tests/run-fixture.ts';

const fewEvents = 'limit.historyCount.suggestContinueAsNew=300';
const fixture = await openRunFixture(() =>
  TestWorkflowEnvironment.createLocal({
    server: { extraArgs: ['--dynamic-config-value', fewEvents] },
  }),
);
const { createList, readRun: readStoredRun, signal, withWorker } = fixture;

test('starts a new history for a long run, and keeps values out of it', async () => {
  const fake = createFakeTreg();
  const treg = createTregClient({
    url: 'https://treg.example',
    token: 'sample',
    fetch: fake.handle,
    now: () => new Date(),
    log: () => undefined,
  });
  const source = { mode: 'sample', treg, tokenFingerprint: tokenFingerprint('sample') } as const;
  const list = await createList({ leads: people(30) });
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
