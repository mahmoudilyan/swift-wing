import { closeToolSearch, openToolSearch, readToolSearch } from '@swift-wing/database';
import { createFakeTreg } from '@swift-wing/enrichment/fake-treg';
import type { FakeTreg } from '@swift-wing/enrichment/fake-treg';
import { createTregClient } from '@swift-wing/enrichment/treg';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createListWorkers, openDatabase } from '../../tests/open-lists.ts';
import { toolSearch } from '../workflows.ts';

const database = await openDatabase();
const namesId = 'theirstack.catalog.keywords';
let environment: TestWorkflowEnvironment;

beforeAll(async () => {
  environment = await TestWorkflowEnvironment.createTimeSkipping();
});

afterAll(async () => {
  await environment.teardown();
});

async function run(text: string, prepare?: (treg: FakeTreg) => Promise<void> | void) {
  const token = 'test-token';
  let time = Date.now();
  const now = () => new Date((time += 10));
  const treg = createFakeTreg({ token, now });
  const client = createTregClient({
    ...{ url: 'https://treg.example', token, now },
    fetch: treg.handle,
    log: () => undefined,
  });
  const { attempt } = await openToolSearch(database, text);
  await prepare?.(treg);
  const { runUntil } = await createListWorkers(environment, {
    database,
    dataSource: { mode: 'sample', treg: client, tokenFingerprint: 'test' },
  });
  await runUntil(() =>
    environment.client.workflow.execute(toolSearch, {
      args: [text, String(attempt)],
      taskQueue: 'people-search',
      workflowId: `tool-search-${text}`,
    }),
  );
  return { choices: await readToolSearch(database, text), treg };
}

test('finds tools by a part of their name', async () => {
  const { choices, treg } = await run('cla');

  expect(choices).toMatchObject({ status: 'done', tools: [{ name: 'Clay' }] });
  expect(treg.calls).toMatchObject([{ endpointId: namesId, costMicros: 0 }]);
});

test('tries again after a short refusal', async () => {
  const refusal = { kind: 'refusal' as const, status: 429, code: 'provider_rate_limited' };

  const { choices } = await run('clay', ({ script }) => {
    script(namesId, [{ ...refusal, retryAfterSeconds: 2 }]);
  });

  expect(choices).toMatchObject({ status: 'done' });
});

test('says so when the tools cannot be looked up', async () => {
  const refusal = { kind: 'refusal' as const, status: 400, code: 'invalid_parameters' };

  const { choices } = await run('notion', ({ script }) => {
    script(
      namesId,
      Array.from({ length: 50 }, () => refusal),
    );
  });

  expect(choices).toEqual({ status: 'failed' });
});

test('keeps an answer that was already saved', async () => {
  const { choices } = await run('slack', async () => {
    const tools = [{ name: 'Slack', slug: 'slack', companyCount: 7 }];
    await closeToolSearch(database, { text: 'slack', attempt: 1, tools });
  });

  expect(choices).toEqual({ status: 'done', tools: [{ name: 'Slack', companyCount: 7 }] });
});
