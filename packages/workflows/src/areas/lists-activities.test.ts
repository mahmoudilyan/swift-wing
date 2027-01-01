import { randomUUID } from 'node:crypto';
import {
  findImportResult,
  findListBuild,
  findPeopleSearch,
  importLeads,
  readCompanyPreview,
  saveCompanySearch,
  savePeopleSearch,
  startListBuild,
} from '@swift-wing/database';
import { createTregClient } from '@swift-wing/enrichment/treg';
import { expect, test } from 'vitest';
import {
  createWorkspace,
  importList,
  listNames,
  openDatabase,
  searchFor,
} from '../../tests/open-lists.ts';
import type { AreaContext } from './area-activities.ts';
import { createListsActivities } from './lists-activities.ts';

const database = await openDatabase();
const dataSource = {
  mode: 'sample' as const,
  tokenFingerprint: 'test',
  treg: createTregClient({
    url: 'https://treg.example',
    token: 'test-token',
    now: () => new Date(),
    fetch: () => Promise.reject(new Error('Nothing may be asked')),
    log: () => undefined,
  }),
};
const dayMs = 24 * 60 * 60 * 1000;
const rules = searchFor({
  kind: 'rule',
  id: 'a',
  field: 'job_title',
  operator: 'any_of',
  values: ['CEO'],
});

function open({
  days = 0,
  source = { mode: 'off' },
}: { days?: number; source?: AreaContext['dataSource'] } = {}) {
  const signals: string[] = [];
  const { activities, maintenance, purge } = createListsActivities({
    checkSite: () => Promise.reject(new Error('No website may be read')),
    database,
    dataSource: source,
    environment: {},
    log: () => undefined,
    now: () => new Date(Date.now() + days * dayMs),
    readCareers: () => Promise.reject(new Error('No website may be read')),
    signalDailyLimitMicros: 0,
    signalWithStart: (_workflow, { workflowId }) => {
      signals.push(workflowId);
      return Promise.resolve(true);
    },
  });
  async function run(jobs: typeof maintenance) {
    for (const job of Object.values(jobs ?? {})) {
      await job();
    }
  }
  return {
    signals,
    activities,
    maintain: () => run(maintenance),
    purge: () => run(purge),
  };
}

async function startBuild(workspaceId: string) {
  const result = await startListBuild(database, {
    workspaceId,
    requestId: randomUUID(),
    destination: { name: 'People' },
    rules,
    leaveOutKnown: true,
    leaveOutDoNotContact: true,
    peopleCount: 10,
    at: new Date(),
  });
  if (result.status !== 'started') {
    throw new Error(result.status);
  }
  return result;
}

test('offers the people search only with a data source', () => {
  expect(Object.keys(open().activities?.['people-search'] ?? {})).toEqual([]);
  expect(Object.keys(open({ source: dataSource }).activities?.['people-search'] ?? {})).toEqual([
    'countPeople',
    'findGuiltyRule',
    'finishSearch',
    'failSearch',
    'countCompanies',
    'failCompanySearch',
    'addPeoplePage',
    'stopBuild',
    'findTools',
    'failToolSearch',
  ]);
});

test('picks up work whose signal was lost', async () => {
  const workspaceId = await createWorkspace(database);
  await importList(database, {
    workspaceId,
    fields: ['name', 'company'],
    rows: [['Ada', 'Acme']],
  });
  const { buildId, listId } = await startBuild(workspaceId);

  const running = open({ source: dataSource });
  await running.maintain();
  const off = open();
  await off.maintain();

  expect(running.signals).toEqual(['lead-index', `list-build-${buildId}`]);
  expect(off.signals).toEqual(['lead-index']);
  expect(await findListBuild(database, { workspaceId, sheetId: listId })).toMatchObject({
    status: 'running',
  });

  await open({ days: 3 }).maintain();

  expect(await findListBuild(database, { workspaceId, sheetId: listId })).toMatchObject({
    status: 'failed',
  });
});

test('forgets searches after a day and left-out rows after thirty days', async () => {
  const workspaceId = await createWorkspace(database);
  const saved = await savePeopleSearch(database, { workspaceId, rules });
  const searchId = saved.status === 'saved' ? saved.searchId : '';
  const cells = ['Ada', 'Acme'];
  const imported = await importLeads(database, {
    workspaceId,
    requestId: randomUUID(),
    destination: { name: 'Leads' },
    fileName: 'leads.csv',
    fileColumns: ['Name', 'Company'],
    targets: [
      { kind: 'field', field: 'name' },
      { kind: 'field', field: 'company' },
    ],
    rows: [{ lineNumber: 2, cells, original: cells, summary: 'Ada, Acme' }],
    rejections: [{ lineNumber: 3, original: ['', 'Acme'], summary: 'Acme', reason: 'No name' }],
  });
  const { importId, listId } =
    imported.status === 'imported' ? imported : { importId: '', listId: '' };

  await open().purge();
  expect(await findPeopleSearch(database, searchId)).toBeDefined();

  await open({ days: 2 }).purge();
  expect(await findPeopleSearch(database, searchId)).toBeUndefined();
  const request = { workspaceId, importId, shownRejections: 10 };
  const before = await findImportResult(database, request);

  await open({ days: 31 }).purge();
  const after = await findImportResult(database, request);

  expect(before).not.toEqual(after);
  expect(JSON.stringify(before)).toContain('No name');
  expect(await listNames(database, workspaceId, listId)).toEqual(['Ada']);
});

test('forgets a company search after a week', async () => {
  const workspaceId = await createWorkspace(database);
  const saved = await saveCompanySearch(database, {
    workspaceId,
    query: {
      technologies: ['salla'],
      without: [],
      match: 'any',
      countries: ['SA'],
      includeUnknownCountry: true,
      seenWithinDays: 180,
      contact: 'any',
      needsProducts: false,
    },
  });
  const searchId = saved.status === 'saved' ? saved.searchId : '';

  await open({ days: 6 }).purge();
  expect(await readCompanyPreview(database, { workspaceId, searchId })).toBeDefined();

  await open({ days: 8 }).purge();
  expect(await readCompanyPreview(database, { workspaceId, searchId })).toBeUndefined();
});
