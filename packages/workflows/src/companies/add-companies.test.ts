import { randomUUID } from 'node:crypto';
import {
  cancelListBuild,
  createSitePace,
  findCredits,
  findListBuild,
  readListBuild,
  startListBuild,
  usageMonth,
} from '@swift-wing/database';
import type { NewListBuild } from '@swift-wing/database';
import { companySearchId, createTregClient } from '@swift-wing/enrichment/treg';
import {
  createFakeTreg,
  createSampleSiteCheck,
  sampleStores,
} from '@swift-wing/enrichment/fake-treg';
import { gulfCountries } from '@swift-wing/shared';
import type { CheckSite, CompanyQuery } from '@swift-wing/shared';
import { MockActivityEnvironment, TestWorkflowEnvironment } from '@temporalio/testing';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import {
  createListWorkers,
  createWorkspace,
  importList,
  listValues,
  openDatabase,
  readHistory,
} from '../../tests/open-lists.ts';
import { createListBuildActivities } from '../list-build-activities.ts';
import { shareSiteChecks } from '../websites/share-site-checks.ts';
import { listBuild } from '../workflows.ts';

const database = await openDatabase();
let environment: TestWorkflowEnvironment;

beforeAll(async () => {
  environment = await TestWorkflowEnvironment.createTimeSkipping();
});

afterAll(async () => {
  await environment.teardown();
});

const gulfStores: CompanyQuery = {
  technologies: ['salla', 'zid'],
  without: [],
  match: 'any',
  countries: [...gulfCountries].toSorted(),
  includeUnknownCountry: true,
  seenWithinDays: 180,
  contact: 'any',
  needsProducts: false,
};
const gulfNames = new Set([
  'Saudi Arabia',
  'United Arab Emirates',
  'Kuwait',
  'Qatar',
  'Bahrain',
  'Oman',
]);
const storesByDomain = new Map(sampleStores.map((store) => [store.domain, store]));

function openSource() {
  const token = 'test-token';
  let time = Date.now();
  const now = () => new Date((time += 10));
  const treg = createFakeTreg({ token, now });
  const client = createTregClient({
    url: 'https://treg.example',
    token,
    now,
    fetch: treg.handle,
    log: () => undefined,
  });
  const checkSite = vi.fn<CheckSite>(createSampleSiteCheck(() => new Date()));
  const dataSource = { mode: 'sample' as const, treg: client, tokenFingerprint: 'test' };
  return { treg, checkSite, dataSource };
}

type Source = ReturnType<typeof openSource>;

function sumCosts({ treg }: Source) {
  return treg.calls.reduce((total, { costMicros }) => total + costMicros, 0);
}

type Changes = {
  workspaceId?: string;
  companyCount?: number;
  query?: Partial<CompanyQuery>;
};

async function start({ query, companyCount = 60, ...changes }: Changes = {}) {
  const workspaceId = changes.workspaceId ?? (await createWorkspace(database, 5_000_000));
  const request: NewListBuild = {
    workspaceId,
    requestId: randomUUID(),
    destination: { name: 'Stores' },
    query: { ...gulfStores, ...query },
    leaveOutKnown: true,
    leaveOutDoNotContact: true,
    companyCount,
    at: new Date(),
  };
  const result = await startListBuild(database, request);
  if (result.status !== 'started') {
    throw new Error(result.status);
  }
  const { buildId, listId } = result;
  return { workspaceId, buildId, listId, workflowId: `list-build-${buildId}` };
}

type Started = Awaited<ReturnType<typeof start>>;

async function run(source: Source, started: Started, workflowIds = [started.workflowId]) {
  const { runUntil } = await createListWorkers(environment, {
    database,
    dataSource: source.dataSource,
    checkSite: source.checkSite,
    signalWithStart: () => Promise.resolve(true),
  });
  await runUntil(async () => {
    for (const workflowId of workflowIds) {
      await environment.client.workflow.execute(listBuild, {
        args: [started.buildId],
        taskQueue: 'people-search',
        workflowId,
      });
    }
  });
}

async function readState({ workspaceId, buildId, listId }: Started) {
  const read = (columnName: string) => listValues(database, { workspaceId, listId, columnName });
  const [build, credits, progress, domains, countries, checked] = await Promise.all([
    readListBuild(database, buildId),
    findCredits(database, { workspaceId, month: usageMonth(new Date()) }),
    findListBuild(database, { workspaceId, sheetId: listId }),
    read('Company domain'),
    read('Country'),
    read('Checked'),
  ]);
  return { build, credits, progress, domains, countries, checked };
}

test('adds each store once, never one that is gone, and charges only for the added ones', async () => {
  const source = openSource();
  const started = await start();

  await run(source, started);

  const { build, credits, progress, domains, countries } = await readState(started);
  expect(build?.status).toBe('finished');
  expect(domains).toHaveLength(60);
  expect(new Set(domains.map((domain) => domain.replace(/^www\./, ''))).size).toBe(60);
  expect(domains.map((domain) => storesByDomain.get(domain)?.state)).not.toContain('gone');
  expect(countries.every((name) => name === '' || gulfNames.has(name))).toBe(true);
  expect(countries).toContain('');
  expect(credits).toMatchObject({ spentMicros: 120_000, reservedMicros: 0 });
  expect(progress?.companies?.goneCount).toBeGreaterThan(0);
  expect(progress?.companies?.checkedCount).toBe(source.checkSite.mock.calls.length);
  const history = await readHistory(environment, started.workflowId);
  for (const text of [domains[0] ?? 'nothing', 'salla', 'dataforseo', '+966']) {
    expect(history).not.toContain(text);
  }
});

function countPlatform(domains: readonly string[], platform: 'salla' | 'zid') {
  return domains.filter((domain) =>
    storesByDomain.get(domain.replace(/^www\./, ''))?.technologies.includes(platform),
  ).length;
}

const usualPagesMicros = 2 * 132_000;

test.each([25, 100])(
  'fills a list of %i from both platforms, and pays for no full pages it cannot use',
  async (n) => {
    const source = openSource();
    const started = await start({ companyCount: n });

    await run(source, started);

    const { domains } = await readState(started);
    expect(domains).toHaveLength(n);
    expect(countPlatform(domains, 'salla')).toBeGreaterThan(n / 4);
    expect(countPlatform(domains, 'zid')).toBeGreaterThan(n / 4);
    expect(sumCosts(source)).toBeLessThan(usualPagesMicros * 0.7);
  },
);

test('reads both platforms to their end, each store once', async () => {
  const source = openSource();
  const started = await start({ companyCount: 95, query: { includeUnknownCountry: false } });

  await run(source, started);

  const { build, domains, progress } = await readState(started);
  expect(build?.status).toBe('finished');
  expect(build?.sources.map(({ isDone }) => isDone)).toEqual([true, true]);
  expect(progress?.companies?.endedEarly).toBe(false);
  expect(new Set(domains).size).toBe(domains.length);
  const keys = source.treg.calls.map(({ key }) => key);
  expect(keys).toHaveLength(3);
  expect(new Set(keys).size).toBe(3);
});

test('says which stores could not be confirmed', async () => {
  const started = await start({ companyCount: 200 });

  await run(openSource(), started);

  const { checked, progress, domains } = await readState(started);
  const unconfirmed = domains.filter((domain) => storesByDomain.get(domain)?.state === 'blocked');
  expect(unconfirmed.length).toBeGreaterThan(0);
  expect(checked.filter((value) => value === 'Not confirmed')).toHaveLength(unconfirmed.length);
  expect(progress?.companies?.unconfirmedCount).toBe(unconfirmed.length);
});

test('adds only stores with a known country when asked to', async () => {
  const source = openSource();
  const started = await start({ companyCount: 30, query: { includeUnknownCountry: false } });

  await run(source, started);

  const { countries } = await readState(started);
  expect(countries).toHaveLength(30);
  expect(countries.every((name) => gulfNames.has(name))).toBe(true);
});

test('leaves out stores with a tool that is not wanted or without the contact', async () => {
  const started = await start({
    companyCount: 20,
    query: { technologies: ['salla'], without: ['tabby'], contact: 'phone' },
  });

  await run(openSource(), started);

  const { domains, progress } = await readState(started);
  expect(domains).toHaveLength(20);
  for (const domain of domains) {
    expect(storesByDomain.get(domain)?.technologies).not.toContain('tabby');
    expect(storesByDomain.get(domain)?.phone).not.toBeNull();
  }
  expect(progress?.companies?.unfitCount).toBeGreaterThan(0);
});

test('leaves out WooCommerce websites that sell next to nothing, at no cost', async () => {
  const started = await start({
    companyCount: 5,
    query: { technologies: ['woocommerce'], countries: [], needsProducts: true },
  });

  await run(openSource(), started);

  const { domains, progress } = await readState(started);
  expect(domains).toHaveLength(5);
  for (const domain of domains) {
    expect(storesByDomain.get(domain)?.productCount).toBeGreaterThanOrEqual(5);
  }
  expect(progress?.companies?.unfitCount).toBeGreaterThan(0);
});

test('checks and pays for no store that is known already', async () => {
  const first = await start({ companyCount: 10 });
  await run(openSource(), first);
  const { domains: known } = await readState(first);
  const workspaceId = await createWorkspace(database, 5_000_000);
  await importList(database, {
    workspaceId,
    fields: ['company', 'company_domain'],
    rows: known.map((domain) => ['Known store', domain]),
  });
  const source = openSource();
  const second = await start({ workspaceId, companyCount: 10 });

  await run(source, second);

  const { domains, progress } = await readState(second);
  expect(domains).toHaveLength(10);
  expect(domains.filter((domain) => known.includes(domain))).toEqual([]);
  expect(source.checkSite.mock.calls.filter(([domain]) => known.includes(domain))).toEqual([]);
  expect(progress?.companies?.knownCount).toBeGreaterThanOrEqual(10);
});

test('gives back the credits of the stores that do not exist', async () => {
  const started = await start({ companyCount: 500, query: { technologies: ['zid'] } });

  await run(openSource(), started);

  const { build, credits, domains } = await readState(started);
  expect(build?.status).toBe('finished');
  expect(domains.length).toBeLessThan(500);
  expect(credits).toMatchObject({ spentMicros: domains.length * 2000, reservedMicros: 0 });
});

test('neither pays nor adds twice when a page is run again', async () => {
  const source = openSource();
  source.treg.script(companySearchId, [{ kind: 'answer_then_drop' }]);
  const started = await start();

  await run(source, started, [started.workflowId, `again-${started.buildId}`]);

  const { credits, domains } = await readState(started);
  expect(domains).toHaveLength(60);
  expect(credits).toMatchObject({ spentMicros: 120_000, reservedMicros: 0 });
});

test('keeps and charges what was added when the source fails in the middle', async () => {
  const source = openSource();
  const refusal = {
    kind: 'refusal' as const,
    status: 429,
    code: 'provider_rate_limited',
    retryAfterSeconds: 300,
  };
  const started = await start({ companyCount: 300 });
  source.checkSite.mockImplementationOnce((domain) => {
    source.treg.script(
      companySearchId,
      Array.from({ length: 1000 }, () => refusal),
    );
    return createSampleSiteCheck(() => new Date())(domain);
  });

  await run(source, started);

  const { build, credits, domains } = await readState(started);
  expect(build?.status).toBe('failed');
  expect(domains.length).toBeGreaterThan(0);
  expect(domains.length).toBeLessThan(100);
  expect(credits).toMatchObject({ spentMicros: domains.length * 2000, reservedMicros: 0 });
});

function answerError(statusCode: number) {
  const tasks = [{ status_code: statusCode, result: [null] }];
  const body = { status_code: 20_000, tasks };
  return { kind: 'provider' as const, status: 200, costMicros: 0, body };
}

test('asks again when the source reports an error inside a good answer', async () => {
  const source = openSource();
  source.treg.script(companySearchId, [answerError(50_000), answerError(40_202)]);
  const started = await start();

  await run(source, started);

  const { build, credits, domains } = await readState(started);
  expect(build?.status).toBe('finished');
  expect(domains).toHaveLength(60);
  expect(credits).toMatchObject({ spentMicros: 120_000, reservedMicros: 0 });
});

test('ends soon and unpaid when the source reports nothing but errors', async () => {
  const source = openSource();
  source.treg.script(
    companySearchId,
    Array.from({ length: 200 }, () => answerError(50_000)),
  );
  const started = await start();

  await run(source, started);

  const { build, credits } = await readState(started);
  expect(build?.status).toBe('failed');
  expect(credits).toMatchObject({ spentMicros: 0, reservedMicros: 0 });
  expect(source.treg.calls.length).toBeLessThan(80);
});

test('adds nothing twice when a worker that hung comes back after another one finished', async () => {
  const source = openSource();
  const sampleCheck = createSampleSiteCheck(() => new Date());
  const started = await start({ companyCount: 120 });
  const { promise: hung, resolve: hang } = Promise.withResolvers<undefined>();
  const { promise: finished, resolve: finish } = Promise.withResolvers<undefined>();
  source.checkSite.mockImplementation(async (domain) => {
    if (source.checkSite.mock.calls.length === 130) {
      hang(undefined);
      await finished;
    }
    return sampleCheck(domain);
  });
  const { runUntil } = await createListWorkers(environment, {
    database,
    dataSource: source.dataSource,
    checkSite: source.checkSite,
    signalWithStart: () => Promise.resolve(true),
  });
  const runAs = (workflowId: string) =>
    environment.client.workflow.execute(listBuild, {
      args: [started.buildId],
      taskQueue: 'people-search',
      workflowId,
    });

  await runUntil(async () => {
    const first = runAs(started.workflowId);
    await hung;
    await runAs(`again-${started.buildId}`);
    finish(undefined);
    await first;
  });

  const { credits, domains } = await readState(started);
  expect(domains).toHaveLength(120);
  expect(new Set(domains).size).toBe(120);
  expect(credits).toMatchObject({ spentMicros: 240_000, reservedMicros: 0 });
});

const pauseMs = 1500;

function openSlowSource({ isShared = false } = {}) {
  const source = openSource();
  const pace = createSitePace(database, { storeMs: 1 });
  const sampleCheck = createSampleSiteCheck(() => new Date());
  const visited: string[] = [];
  const visits = { good: 0, refused: 0, isRefusing: false };
  const readPlatform = (domain: string) =>
    storesByDomain.get(domain)?.technologies.includes('salla') ? 'salla' : 'zid';
  const visit: CheckSite = async (domain) => {
    const network = readPlatform(domain);
    const turn = await pace.claim(network);
    const wait = { state: 'waiting' as const, network, wasRefused: false };
    if (!turn.isMine) {
      const { isPaused, waitMs } = turn;
      return { ...wait, isPaused, waitMs, hasAnsweredOthers: false };
    }
    if (network === 'salla' && (visits.isRefusing || (visits.good > 0 && visits.good % 40 === 0))) {
      visits.refused += 1;
      visits.good += 1;
      const paused = await pace.notePause(network, pauseMs);
      return { ...wait, ...paused, wasRefused: true, isPaused: true };
    }
    visits.good += network === 'salla' ? 1 : 0;
    visited.push(domain.replace(/^www\./, ''));
    await pace.noteAnswer(network);
    return { ...(await sampleCheck(domain)), network };
  };
  source.checkSite.mockImplementation(
    isShared ? shareSiteChecks({ checkSite: visit, database, now: () => new Date() }) : visit,
  );
  return { ...source, visited, visits };
}

test('waits when the platform asks to slow down, and neither guesses nor charges', async () => {
  const source = openSlowSource();
  const started = await start({ companyCount: 150, query: { technologies: ['salla'] } });

  await run(source, started);

  const { build, checked, credits, domains, progress } = await readState(started);
  expect(build?.status).toBe('finished');
  expect(source.visits.refused).toBeGreaterThan(1);
  expect(domains).toHaveLength(150);
  const unconfirmed = domains.filter((domain) => storesByDomain.get(domain)?.state === 'blocked');
  expect(checked.filter((value) => value === 'Not confirmed')).toHaveLength(unconfirmed.length);
  expect(progress?.companies).toMatchObject({ uncheckedCount: 0, waiting: null });
  expect(credits).toMatchObject({ spentMicros: 300_000, reservedMicros: 0 });
});

test('visits a store once for all workspaces', async () => {
  const first = openSlowSource({ isShared: true });
  await run(first, await start({ companyCount: 30, query: { technologies: ['zid'] } }));
  const second = openSlowSource({ isShared: true });
  const started = await start({ companyCount: 40, query: { technologies: ['zid'] } });
  await run(second, started);

  expect((await readState(started)).domains).toHaveLength(40);
  const visited = [...first.visited, ...second.visited];
  expect(second.visited.length).toBeGreaterThan(0);
  expect(new Set(visited).size).toBe(visited.length);
});

test('says what it waits for, survives a restart and stops at once', async () => {
  const source = openSlowSource();
  source.visits.isRefusing = true;
  const started = await start({ companyCount: 20, query: { technologies: ['salla'] } });
  const list = { workspaceId: started.workspaceId, sheetId: started.listId };
  const readWaiting = async () => (await findListBuild(database, list))?.companies?.waiting;
  const openWorkers = () =>
    createListWorkers(environment, {
      ...{ database, dataSource: source.dataSource, checkSite: source.checkSite },
      maxCachedWorkflows: 0,
      signalWithStart: () => Promise.resolve(true),
    });

  const first = await openWorkers();
  const handle = await first.runUntil(async () => {
    const opened = await environment.client.workflow.start(listBuild, {
      args: [started.buildId],
      ...{ taskQueue: 'people-search', workflowId: started.workflowId },
    });
    await vi.waitFor(
      async () => {
        expect(await readWaiting()).toMatchObject({ platform: 'Salla' });
      },
      { timeout: 10_000 },
    );
    return opened;
  });
  const pages = source.treg.calls.length;

  source.visits.isRefusing = false;
  const second = await openWorkers();
  await second.runUntil(async () => {
    await vi.waitFor(
      async () => {
        const { build } = await readState(started);
        expect(build?.addedCount).toBeGreaterThan(0);
      },
      { timeout: 10_000 },
    );
    source.visits.isRefusing = true;
    await cancelListBuild(database, list);
    await handle.result();
  });

  const { build, credits, domains } = await readState(started);
  expect(source.treg.calls.length).toBe(pages);
  expect(['cancelled', 'finished']).toContain(build?.status);
  expect(credits).toMatchObject({ spentMicros: domains.length * 2000, reservedMicros: 0 });
});

test('sleeps between two stores when the server owner chose a very slow pace', async () => {
  const source = openSource();
  const waitMs = 5 * 60_000;
  source.checkSite.mockResolvedValue({
    ...{ state: 'waiting', network: 'salla', waitMs },
    ...{ isPaused: false, wasRefused: false, hasAnsweredOthers: false },
  });
  const { buildId } = await start({ companyCount: 20, query: { technologies: ['salla'] } });
  const activities = createListBuildActivities({
    ...{ database, treg: source.dataSource.treg, checkSite: source.checkSite },
    now: () => new Date(),
    signalWithStart: () => Promise.resolve(true),
  });

  const answer = await new MockActivityEnvironment().run(
    (id: string) => activities.addPeoplePage(id),
    buildId,
  );

  expect(answer.isDone).toBe(false);
  expect(answer.waitMs).toBeCloseTo(waitMs, -4);
});
