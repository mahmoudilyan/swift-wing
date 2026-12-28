import { randomUUID } from 'node:crypto';
import {
  deleteList,
  findCredits,
  findListBuild,
  readListBuild,
  startListBuild,
  usageMonth,
} from '@swift-wing/database';
import type { NewListBuild } from '@swift-wing/database';
import { createFakeTreg } from '@swift-wing/enrichment/fake-treg';
import { createTregClient } from '@swift-wing/enrichment/treg';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { afterAll, beforeAll, expect, test } from 'vitest';
import {
  createListWorkers,
  createWorkspace,
  importList,
  listNames,
  listValues,
  openDatabase,
  readHistory,
  searchFor,
} from '../tests/open-lists.ts';
import type { AreaContext } from './areas/area-activities.ts';
import { listBuild } from './workflows.ts';

const database = await openDatabase();
const search = 'dropleads.people.search';
let environment: TestWorkflowEnvironment;

beforeAll(async () => {
  environment = await TestWorkflowEnvironment.createTimeSkipping();
});

afterAll(async () => {
  await environment.teardown();
});

function openTreg() {
  const token = 'test-token';
  let time = Date.now();
  const now = () => new Date((time += 1000));
  const treg = createFakeTreg({ token, now });
  const client = createTregClient({
    url: 'https://treg.example',
    token,
    now,
    fetch: treg.handle,
    log: () => undefined,
  });
  const dataSource = { mode: 'sample' as const, treg: client, tokenFingerprint: 'test' };
  return { treg, dataSource };
}

const signals: string[] = [];

function openWorkers(dataSource: AreaContext['dataSource']) {
  signals.length = 0;
  return createListWorkers(environment, {
    database,
    dataSource,
    signalWithStart: (_workflow, { workflowId }) => {
      signals.push(workflowId);
      return Promise.resolve(true);
    },
  });
}

function readCredits(workspaceId: string) {
  return findCredits(database, { workspaceId, month: usageMonth(new Date()) });
}

const machinery = searchFor({
  kind: 'rule',
  id: 'a',
  field: 'industry',
  operator: 'any_of',
  values: ['machinery'],
});

async function start(changes: Partial<NewListBuild> = {}) {
  const workspaceId = changes.workspaceId ?? (await createWorkspace(database, 1_000_000));
  const result = await startListBuild(database, {
    workspaceId,
    requestId: randomUUID(),
    destination: { name: 'Machinery' },
    rules: machinery,
    leaveOutKnown: true,
    leaveOutDoNotContact: true,
    peopleCount: 150,
    at: new Date(),
    ...changes,
  });
  if (result.status !== 'started') {
    throw new Error(result.status);
  }
  const { buildId, listId } = result;
  return { workspaceId, buildId, listId, workflowId: `list-build-${buildId}` };
}

type Started = Awaited<ReturnType<typeof start>>;

function runBuild({ buildId, workflowId }: Started) {
  return environment.client.workflow.execute(listBuild, {
    args: [buildId],
    taskQueue: 'people-search',
    workflowId,
  });
}

async function readState({ workspaceId, buildId, listId }: Started) {
  const [build, credits, names, progress] = await Promise.all([
    readListBuild(database, buildId),
    readCredits(workspaceId),
    listNames(database, workspaceId, listId),
    findListBuild(database, { workspaceId, sheetId: listId }),
  ]);
  return { build, credits, names, progress };
}

test('adds the people asked for, page by page, and charges only for them', async () => {
  const { treg, dataSource } = openTreg();
  const started = await start();
  const { runUntil } = await openWorkers(dataSource);

  await runUntil(() => runBuild(started));

  const { build, credits, names } = await readState(started);
  expect(build?.status).toBe('finished');
  expect(new Set(names).size).toBeGreaterThan(100);
  expect(names).toHaveLength(150);
  expect(credits).toMatchObject({ spentMicros: 150_000, reservedMicros: 0 });
  expect(treg.calls.map(({ endpointId }) => endpointId)).toEqual([search, search, search]);
  expect(signals).toEqual(['lead-index', 'lead-index', 'lead-index']);
  const history = await readHistory(environment, started.workflowId);
  for (const text of [names[0] ?? 'nobody', 'linkedin.com', 'machinery', 'dropleads']) {
    expect(history).not.toContain(text);
  }
});

test('fills in the country when the rules allow only one', async () => {
  const inCountries = (...values: string[]) =>
    searchFor(...machinery.rules, {
      kind: 'rule',
      id: 'b',
      field: 'country',
      operator: 'any_of',
      values,
    });
  const { dataSource } = openTreg();
  const one = await start({ rules: inCountries('de'), peopleCount: 3 });
  const several = await start({ rules: inCountries('Germany', 'France'), peopleCount: 3 });
  const { runUntil } = await openWorkers(dataSource);

  await runUntil(async () => {
    await runBuild(one);
    await runBuild(several);
  });

  expect(await listValues(database, { ...one, columnName: 'Country' })).toEqual([
    'Germany',
    'Germany',
    'Germany',
  ]);
  expect(await listValues(database, { ...several, columnName: 'Country' })).toEqual(['', '', '']);
});

test('leaves out a person who was imported a moment before', async () => {
  const first = openTreg();
  const reference = await start({ peopleCount: 100 });
  const readers = await openWorkers(first.dataSource);
  await readers.runUntil(() => runBuild(reference));
  const page = await readState(reference);
  const knownName = page.names[0] ?? '';
  const workspaceId = await createWorkspace(database, 1_000_000);
  const outcome = await first.dataSource.treg.searchPeople({
    workspaceId,
    filters: { industries: ['machinery'] },
    page: 1,
    purpose: 'preview',
    idempotencyKey: randomUUID(),
  });
  const known =
    outcome.kind === 'found'
      ? outcome.value.people.find(({ name }) => name === knownName)
      : undefined;
  await importList(database, {
    workspaceId,
    fields: ['name', 'company', 'linkedin_url'],
    rows: [[known?.name ?? '', known?.company ?? '', known?.linkedinUrl ?? '']],
  });
  const started = await start({ workspaceId, peopleCount: 99 });
  const { dataSource } = openTreg();
  const { runUntil } = await openWorkers(dataSource);

  await runUntil(() => runBuild(started));

  const { names, credits } = await readState(started);
  expect(names).toEqual(page.names.slice(1));
  expect(credits).toMatchObject({ spentMicros: 99_000, reservedMicros: 0 });
});

test('neither pays nor adds twice when a page is run again', async () => {
  const { treg, dataSource } = openTreg();
  treg.script(search, [{ kind: 'answer_then_drop' }]);
  const started = await start();
  const { runUntil } = await openWorkers(dataSource);

  await runUntil(async () => {
    await runBuild(started);
    await environment.client.workflow.execute(listBuild, {
      args: [started.buildId],
      taskQueue: 'people-search',
      workflowId: `again-${started.buildId}`,
    });
  });

  const { names, credits } = await readState(started);
  expect(names).toHaveLength(150);
  expect(credits).toMatchObject({ spentMicros: 150_000, reservedMicros: 0 });
});

test('waits while the source is busy', async () => {
  const { treg, dataSource } = openTreg();
  const refusal = {
    kind: 'refusal' as const,
    status: 429,
    code: 'provider_rate_limited',
    retryAfterSeconds: 60,
  };
  treg.script(
    search,
    Array.from({ length: 20 }, () => refusal),
  );
  const started = await start({ peopleCount: 10 });
  const { runUntil } = await openWorkers(dataSource);

  await runUntil(() => runBuild(started));

  const { build, names } = await readState(started);
  expect(build?.status).toBe('finished');
  expect(names).toHaveLength(10);
});

test('stops and gives the held credits back when the source refuses for a day', async () => {
  const { treg, dataSource } = openTreg();
  const refusal = {
    kind: 'refusal' as const,
    status: 429,
    code: 'provider_rate_limited',
    retryAfterSeconds: 300,
  };
  treg.script(
    search,
    Array.from({ length: 1000 }, () => refusal),
  );
  const started = await start();
  const { runUntil } = await openWorkers(dataSource);

  await runUntil(() => runBuild(started));

  const { build, names, credits, progress } = await readState(started);
  expect(build?.status).toBe('failed');
  expect(progress).toMatchObject({ status: 'failed' });
  expect(names).toEqual([]);
  expect(credits).toMatchObject({ spentMicros: 0, reservedMicros: 0 });
});

test('stops without a search when the list was deleted', async () => {
  const { treg, dataSource } = openTreg();
  const started = await start();
  await deleteList(database, { workspaceId: started.workspaceId, sheetId: started.listId });
  const { runUntil } = await openWorkers(dataSource);

  await runUntil(() => runBuild(started));

  expect(treg.calls).toEqual([]);
  expect(await readCredits(started.workspaceId)).toMatchObject({ reservedMicros: 0 });
});
