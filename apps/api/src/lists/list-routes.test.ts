import { randomUUID } from 'node:crypto';
import {
  claimDataSource,
  ensureEnrichmentColumn,
  findListBuild,
  findRun,
  indexLeadChanges,
  listLeads,
  listLiveColumns,
  readListBuild,
  savePeoplePage,
  startColumnRun,
} from '@swift-wing/database';
import {
  createdSchema,
  emptyLeadView,
  listBuilderSchema,
  listPageSchema,
} from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { createImportForm, openListApi, titleRules } from '../../tests/open-list-api.ts';
import type { TestWorkspace } from '../../tests/open-list-api.ts';

const { database, signals, temporal, openWorkspace } = await openListApi();
const missing = { status: 404, body: { error: 'This list does not exist.' } };
const invalid = { status: 400, body: { error: 'The request is not valid.' } };

function describeSearch(changes: object = {}) {
  return {
    source: 'people_search',
    requestId: randomUUID(),
    name: 'Managers',
    rules: titleRules('Plant Manager'),
    leaveOutKnown: true,
    leaveOutDoNotContact: true,
    peopleCount: 200,
    ...changes,
  };
}

async function create(workspace: TestWorkspace, list: object) {
  return (await workspace.read(createdSchema, 'POST', '/lists', list)).id;
}

async function importLeads(workspace: TestWorkspace, rows: readonly string[]) {
  const form = createImportForm(['Name,Company,Title', ...rows].join('\n'), {
    requestId: randomUUID(),
    name: 'Referrals',
    columns: (['name', 'company', 'job_title'] as const).map((field, index) => ({
      index,
      target: { kind: 'field', field },
    })),
  });
  await workspace.read(createdSchema, 'POST', '/imports', form);
  await indexLeadChanges(database);
  const { lists } = await workspace.read(listPageSchema, 'GET', '/lists?q=Referrals');
  return lists[0]?.id ?? '';
}

test('creates an empty list once', async () => {
  const workspace = await openWorkspace();
  const requestId = randomUUID();

  const ids = await Promise.all([
    create(workspace, { requestId, name: ' Prospects ' }),
    create(workspace, { requestId, name: 'Prospects' }),
  ]);

  expect(ids).toEqual([requestId, requestId]);
  expect(await workspace.send('POST', '/lists', { name: '' })).toEqual(invalid);
  const other = await openWorkspace();
  expect(await other.send('POST', '/lists', { requestId, name: 'Mine' })).toEqual(invalid);
  expect(await workspace.read(listPageSchema, 'GET', '/lists')).toMatchObject({
    totalCount: 1,
    lists: [{ name: 'Prospects', source: 'csv', activity: { state: 'not_run' }, leadCount: 0 }],
  });
});

test('starts filling a list with found people, and shows how far it is', async () => {
  const workspace = await openWorkspace(1_000_000);
  const list = describeSearch();
  signals.length = 0;

  const id = await create(workspace, list);
  const repeated = await create(workspace, list);

  expect(repeated).toBe(id);
  expect(new Set(signals).size).toBe(1);
  const buildId = signals[0]?.replace('list-build-', '') ?? '';
  const person = {
    name: 'Ada Example',
    jobTitle: 'Plant Manager',
    company: 'Acme',
    linkedinUrl: 'https://www.linkedin.com/in/ada',
    industry: '',
    companySize: '',
  };
  const page = { branch: 0, page: 1, branchCount: 1, people: [person], isLast: false };
  await savePeoplePage(database, { buildId, ...page });
  expect(await workspace.read(listPageSchema, 'GET', '/lists')).toMatchObject({
    creditsUsedMicros: 1000,
    lists: [
      {
        source: 'people_search',
        leadCount: 1,
        spentMicros: 1000,
        activity: { state: 'adding', done: 1, total: 200 },
      },
    ],
  });
  expect(await workspace.read(listBuilderSchema, 'GET', '/lists/builder')).toMatchObject({
    creditsLeft: 800,
  });
  expect(await workspace.send('POST', `/lists/${id}/people`, describeSearch())).toEqual({
    status: 409,
    body: {
      error: 'Leads are still being added to this list. Wait until that is done.',
      code: 'already_adding',
    },
  });
});

test('adds people to a list of its own, even while the workflows cannot be reached', async () => {
  const workspace = await openWorkspace();
  const id = await create(workspace, { name: 'Prospects' });
  temporal.isReachable = false;
  try {
    const answer = await workspace.send('POST', `/lists/${id}/people`, describeSearch());
    expect(answer).toEqual({ status: 201, body: { id } });
  } finally {
    temporal.isReachable = true;
  }
  expect(
    await findListBuild(database, { workspaceId: workspace.workspaceId, sheetId: id }),
  ).toEqual({
    status: 'running',
    addedCount: 0,
    requestedCount: 200,
    finishedAt: null,
    companies: null,
  });
  const stranger = await openWorkspace();
  expect(await stranger.send('POST', `/lists/${id}/people`, describeSearch())).toEqual(missing);
});

test('starts no list that the credits do not cover', async () => {
  const workspace = await openWorkspace(4_347_900);
  const send = (peopleCount: number) =>
    workspace.send('POST', '/lists', describeSearch({ peopleCount }));

  expect(await send(4348)).toEqual({
    status: 409,
    body: {
      error: 'You have 4,347 credits left. Add fewer people, or get more credits.',
      code: 'not_enough_credits',
    },
  });
  expect(await send(10_001)).toEqual(invalid);
  const answers = await Promise.all([send(3000), send(3000)]);
  expect(answers.map(({ status }) => status).toSorted()).toEqual([201, 409]);
  expect(await workspace.read(listPageSchema, 'GET', '/lists')).toMatchObject({ totalCount: 1 });
});

test('refuses a search that cannot be asked, and any search without a data source', async () => {
  const workspace = await openWorkspace();
  const tooWide = titleRules('CEO');
  const conflict = {
    ...tooWide,
    rules: [...tooWide.rules, ...titleRules('Chef').rules.map((rule) => ({ ...rule, id: 'b' }))],
  };

  expect(await workspace.send('POST', '/lists', describeSearch({ rules: conflict }))).toMatchObject(
    { status: 400, body: { code: 'rule_refused', ruleId: 'b' } },
  );
  await claimDataSource(database, { mode: 'off', at: new Date() });
  try {
    expect(await workspace.send('POST', '/lists', describeSearch())).toEqual({
      status: 503,
      body: {
        error: 'Finding people is not set up on this server.',
        code: 'search_not_set_up',
      },
    });
  } finally {
    await claimDataSource(database, { mode: 'sample', at: new Date() });
  }
  expect(await workspace.read(listPageSchema, 'GET', '/lists')).toMatchObject({ totalCount: 0 });
});

test('creates a list from leads that match, and describes what can be built', async () => {
  const workspace = await openWorkspace();
  const imported = await importLeads(workspace, ['Ada,Acme,CEO', 'Bob,Beta,Chef']);
  const requestId = randomUUID();
  const list = { source: 'leads', requestId, name: 'CEOs', rules: titleRules('CEO'), isLive: true };

  expect(await create(workspace, list)).toBe(requestId);
  expect(await create(workspace, list)).toBe(requestId);

  const page = await workspace.read(listPageSchema, 'GET', '/lists');
  expect(page.lists).toMatchObject([
    { id: imported, isLive: false },
    { id: requestId, isLive: true, leadCount: 1, activity: { state: 'none' } },
  ]);
  const read = (query = '') => workspace.send('GET', `/lists/builder${query}`);
  expect(await read(`?into=${imported}`)).toMatchObject({
    status: 200,
    body: {
      peopleCount: 2,
      listCount: 1,
      lists: [{ id: imported, name: 'Referrals' }],
      creditsLeft: null,
      into: { id: imported, name: 'Referrals' },
    },
  });
  expect(await read()).toMatchObject({ body: { into: null } });
  expect(await read(`?into=${requestId}`)).toEqual(missing);
  expect(await read('?into=one')).toEqual(missing);
  expect(await (await openWorkspace()).send('GET', `/lists/builder?into=${imported}`)).toEqual(
    missing,
  );
});

test('renames and deletes only lists of the workspace', async () => {
  const workspace = await openWorkspace(1_000_000);
  const stranger = await openWorkspace();
  const id = await create(workspace, describeSearch());
  const buildId = signals.at(-1)?.replace('list-build-', '') ?? '';
  const path = `/lists/${id}`;

  expect(await stranger.send('PATCH', path, { name: 'Mine' })).toEqual(missing);
  expect(await stranger.send('DELETE', path)).toEqual(missing);
  expect(await stranger.send('GET', `${path}/uses`)).toEqual(missing);
  expect(await workspace.send('GET', `${path}/uses`)).toEqual({
    status: 200,
    body: { audiences: [], workflows: [], signals: [], signalsLeavingOut: [] },
  });
  expect(await workspace.send('PATCH', path, { name: ' ' })).toEqual(invalid);
  expect(await workspace.send('PATCH', path, { name: ' Buyers ' })).toEqual({
    status: 200,
    body: { id },
  });
  expect(await workspace.read(listPageSchema, 'GET', '/lists')).toMatchObject({
    lists: [{ name: 'Buyers' }],
  });

  expect(await workspace.send('DELETE', path)).toEqual({ status: 204, body: undefined });

  expect(signals.at(-1)).toBe('lead-index');
  expect(await workspace.send('DELETE', path)).toEqual(missing);
  expect(await workspace.send('GET', `${path}/uses`)).toEqual(missing);
  expect(await workspace.send('PATCH', path, { name: 'Again' })).toEqual(missing);
  expect(await workspace.send('PATCH', '/lists/one', { name: 'Again' })).toEqual(missing);
  expect(await readListBuild(database, buildId)).toMatchObject({ status: 'cancelled' });
  expect(await workspace.read(listBuilderSchema, 'GET', '/lists/builder')).toMatchObject({
    creditsLeft: 1000,
  });
});

test('deleting a list ends its runs and tells them at once', async () => {
  const workspace = await openWorkspace();
  const { workspaceId } = workspace;
  const sheetId = await importLeads(workspace, ['Ada Lovelace,Engines,Analyst']);
  const [name, company] = await listLiveColumns(database, sheetId);
  const added = await ensureEnrichmentColumn(database, {
    workspaceId,
    sheetId,
    output: 'work_email',
    inputs: [
      { name: 'name', columnId: name?.id ?? '' },
      { name: 'company', columnId: company?.id ?? '' },
    ],
  });
  const run = await startColumnRun(database, {
    workspaceId,
    sheetId,
    columnId: added.status === 'added' ? added.columnId : '',
    selection: { kind: 'all' },
    include: { failed: false, notFound: false, found: false, typed: false },
    limitMicros: 1_000_000,
  });
  const runId = run.status === 'started' ? run.runId : '';

  expect(await workspace.send('DELETE', `/lists/${sheetId}`)).toMatchObject({ status: 204 });

  expect(signals.slice(-2)).toEqual(['lead-index', `enrichment-run-${runId}`]);
  expect(await findRun(database, { workspaceId, runId })).toMatchObject({
    run: { status: 'ending' },
  });
});

test('remembers who may not be contacted', async () => {
  const workspace = await openWorkspace();
  const { workspaceId } = workspace;
  const listId = await importLeads(workspace, ['Ada,Acme,CEO', 'Bob,Beta,Chef']);
  const list = { workspaceId, sheetId: listId, view: emptyLeadView };
  const page = await listLeads(database, { ...list, offset: 0, limit: 1 });
  const leadIds = page?.leads.map(({ id }) => id) ?? [];

  const answer = await workspace.send('POST', '/do-not-contact', { listId, leadIds });

  expect(answer).toEqual({ status: 200, body: { leadCount: 1 } });
  expect(await workspace.read(listBuilderSchema, 'GET', '/lists/builder')).toMatchObject({
    doNotContactCount: 1,
  });
  const stranger = await openWorkspace();
  expect(await stranger.send('POST', '/do-not-contact', { listId, leadIds })).toEqual(missing);
});

test('stops filling a list at once and gives the reserved credits back', async () => {
  const workspace = await openWorkspace(1_000_000);
  const sheetId = await create(workspace, describeSearch());
  const list = { workspaceId: workspace.workspaceId, sheetId };
  expect(await findListBuild(database, list)).toMatchObject({ status: 'running' });

  const other = await openWorkspace();
  expect(await other.send('POST', `/lists/${sheetId}/stop-adding`)).toMatchObject(missing);
  expect(await findListBuild(database, list)).toMatchObject({ status: 'running' });

  for (let round = 0; round < 2; round += 1) {
    expect(await workspace.send('POST', `/lists/${sheetId}/stop-adding`)).toMatchObject({
      status: 204,
    });
    expect(await findListBuild(database, list)).toMatchObject({ status: 'cancelled' });
    const { creditsLeft } = await workspace.read(listBuilderSchema, 'GET', '/lists/builder');
    expect(creditsLeft).toBe(1000);
  }
});
