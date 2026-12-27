import { randomUUID } from 'node:crypto';
import {
  addToDoNotContact,
  beginRun,
  changeRunStatus,
  claimDataSource,
  createLeadList,
  ensureEnrichmentColumn,
  ensureWorkspace,
  findRun,
  findSheetPage,
  importLeads,
  indexWorkspaceChanges,
  listLiveColumns,
  reserveLookup,
  saveAttemptOutcome,
  saveCellResult,
  savePeoplePage,
  settleLookup,
  startColumnRun,
  startListBuild,
  takeRows,
} from '@swift-wing/database';
import type { Database, RunStatus } from '@swift-wing/database';
import type { Rule, RuleGroup } from '@swift-wing/shared';
import { z } from 'zod';
import { createLeads, operationsLeaders, shareOut, toPerson } from './list-examples.ts';
import type { ExampleLead } from './list-examples.ts';
import { removeWorkspace } from './remove-workspace.ts';

export const listScenarioSchema = z.object({ name: z.enum(['empty', 'filled', 'off']) });

type RowRun = { workspaceId: string; runId: string };
type Lookups = { listId: string; found: number; missed: number; credits: number };

const endpointId = 'crawl4ai.people.email.find';
const parallelRows = 16;
const at = new Date();

function required<Value>(value: Value | undefined, what: string) {
  if (value === undefined) {
    throw new Error(`${what} is missing`);
  }
  return value;
}

function ruleGroup(...rules: Omit<Rule, 'id' | 'kind'>[]): RuleGroup {
  return {
    kind: 'group',
    id: 'top',
    match: 'all',
    rules: rules.map((rule, index) => ({ kind: 'rule', id: `r${String(index + 1)}`, ...rule })),
  };
}

function createActions(database: Database, workspaceId: string) {
  async function importList(name: string, leads: readonly ExampleLead[]) {
    const result = await importLeads(database, {
      workspaceId,
      requestId: randomUUID(),
      destination: { name },
      fileName: 'leads.csv',
      fileColumns: ['Name', 'Company', 'Job title', 'Phone'],
      targets: (['name', 'company', 'job_title', 'phone'] as const).map((field) => ({
        kind: 'field',
        field,
      })),
      rows: leads.map(({ company, jobTitle, name: lead, phone }, index) => {
        const cells = [lead, company, jobTitle, phone];
        return { lineNumber: index + 2, cells, original: cells, summary: '' };
      }),
      rejections: [],
    });
    if (result.status !== 'imported') {
      throw new Error(result.status);
    }
    return result.listId;
  }

  async function buildList(name: string, leads: readonly ExampleLead[]) {
    const build = await startListBuild(database, {
      workspaceId,
      requestId: randomUUID(),
      destination: { name },
      rules: ruleGroup({ field: 'country', operator: 'any_of', values: ['Germany'] }),
      leaveOutKnown: false,
      leaveOutDoNotContact: false,
      peopleCount: leads.length,
      at,
    });
    if (build.status !== 'started') {
      throw new Error(build.status);
    }
    await savePeoplePage(database, {
      buildId: build.buildId,
      branch: 0,
      page: 1,
      branchCount: 1,
      people: leads.map(toPerson),
      isLast: true,
    });
    return build.listId;
  }

  async function addEmails(listId: string) {
    const columns = await listLiveColumns(database, listId);
    const idOf = (field: string) =>
      required(columns.find((column) => column.field === field)?.id, field);
    const added = await ensureEnrichmentColumn(database, {
      workspaceId,
      sheetId: listId,
      output: 'work_email',
      inputs: [
        { name: 'name', columnId: idOf('name') },
        { name: 'company', columnId: idOf('company') },
      ],
    });
    if (added.status !== 'added') {
      throw new Error(added.status);
    }
    return added.columnId;
  }

  async function answerRow(run: RowRun, rowId: string, costMicros: number, isFound: boolean) {
    const row = { ...run, rowId };
    const email = `lead-${rowId.slice(-8)}@example.com`;
    const reserved = await reserveLookup(database, {
      ...row,
      pass: 1,
      position: 1,
      endpointId,
      inputHash: `example-${rowId}`,
      priceMicros: costMicros,
      tokenFingerprint: 'example',
      at,
    });
    if (!('lookupId' in reserved)) {
      throw new Error(reserved.kind);
    }
    await settleLookup(database, {
      ...row,
      lookupId: reserved.lookupId,
      answer: isFound
        ? { status: 'found', costMicros, value: email, verification: 'verified' }
        : { status: 'not_found', costMicros },
    });
    await saveAttemptOutcome(database, {
      ...row,
      pass: 1,
      position: 1,
      outcome: isFound ? 'accepted' : 'not_found',
    });
    await saveCellResult(database, {
      ...row,
      result: isFound ? { status: 'found', value: email, endpointId } : { status: 'not_found' },
    });
  }

  async function lookUp(
    { credits, found, listId, missed }: Lookups,
    { columnId, rowIds }: { columnId: string; rowIds?: string[] },
  ) {
    const started = await startColumnRun(database, {
      workspaceId,
      sheetId: listId,
      columnId,
      selection: rowIds === undefined ? { kind: 'all' } : { kind: 'rows', rowIds },
      include: { failed: true, notFound: true, found: true, typed: true },
      limitMicros: 5_000_000,
    });
    if (started.status !== 'started') {
      throw new Error(started.status);
    }
    const run = { workspaceId, runId: started.runId };
    await beginRun(database, run);
    const costs = shareOut(credits * 1000, found + missed);
    for (let start = 0; start < costs.length; start += parallelRows) {
      const batch = costs.slice(start, start + parallelRows);
      const taken = await takeRows(database, {
        ...run,
        openRowIds: [],
        limit: batch.length,
        at,
      });
      if (taken.kind !== 'rows' || taken.rows.length !== batch.length) {
        throw new Error('The run cannot take its rows');
      }
      await Promise.all(
        taken.rows.map(({ rowId }, offset) =>
          answerRow(run, rowId, batch[offset] ?? 0, start + offset < found),
        ),
      );
    }
    return run;
  }

  async function move(run: RowRun, ...statuses: Exclude<RunStatus, 'paused'>[]) {
    for (const to of statuses) {
      const { status, revision } = required(await findRun(database, run), 'The run').run;
      await changeRunStatus(database, { ...run, from: status, revision, to });
    }
  }

  async function pause(run: RowRun) {
    const { status, revision } = required(await findRun(database, run), 'The run').run;
    await changeRunStatus(database, {
      ...run,
      from: status,
      revision,
      to: 'paused',
      pauseReason: 'spending_limit',
    });
  }

  async function listRowIds(listId: string) {
    const page = await findSheetPage(database, {
      workspaceId,
      sheetId: listId,
      page: 1,
      pageSize: 1000,
    });
    return page?.rows.map(({ id }) => id) ?? [];
  }

  async function createLiveList(name: string, rules: RuleGroup) {
    const result = await createLeadList(database, {
      workspaceId,
      requestId: randomUUID(),
      name,
      rules,
      isLive: true,
    });
    if (result.status !== 'created') {
      throw new Error(result.status);
    }
  }

  return { addEmails, buildList, createLiveList, importList, listRowIds, lookUp, move, pause };
}

async function fillLists(database: Database, workspaceId: string) {
  const actions = createActions(database, workspaceId);
  const operations = await actions.importList('Operations leaders, spring outbound', [
    ...operationsLeaders.map(([name, jobTitle, company]) => ({
      name,
      jobTitle,
      company,
      phone: '',
    })),
    ...createLeads({
      count: 110,
      from: 0,
      titleAt: (index) => (index < 3 ? 'Head of Operations' : 'Operations manager'),
      hasPhone: (index) => index >= 10 && index < 51,
    }),
  ]);
  const clinics = await actions.importList(
    'Clinic owners, north west',
    createLeads({
      count: 120,
      from: 110,
      titleAt: (index) => (index < 64 ? 'Clinic Director' : 'Owner'),
    }),
  );
  const food = await actions.buildList(
    'Food producers, DACH',
    createLeads({ count: 2100, from: 230, titleAt: () => 'Plant manager' }),
  );
  const tradeShow = await actions.importList(
    'Trade show contacts',
    createLeads({ count: 86, from: 2330, titleAt: () => 'Buyer' }),
  );
  const freight = await actions.buildList(
    'Freight buyers',
    createLeads({
      count: 400,
      from: 2416,
      titleAt: (index) => (index < 111 ? 'Head of Freight' : 'Freight buyer'),
    }),
  );
  await actions.move(
    await actions.lookUp(
      { listId: tradeShow, found: 71, missed: 15, credits: 1072 },
      { columnId: await actions.addEmails(tradeShow) },
    ),
    'finished',
  );
  await actions.move(
    await actions.lookUp(
      { listId: freight, found: 158, missed: 52, credits: 1000 },
      { columnId: await actions.addEmails(freight) },
    ),
    'ending',
    'ended',
  );
  const clinicEmails = await actions.addEmails(clinics);
  const lastClinics = (await actions.listRowIds(clinics)).slice(-32);
  await actions.move(
    await actions.lookUp(
      { listId: clinics, found: 32, missed: 0, credits: 257 },
      { columnId: clinicEmails, rowIds: lastClinics },
    ),
    'finished',
  );
  await actions.pause(
    await actions.lookUp(
      { listId: clinics, found: 64, missed: 0, credits: 640 },
      { columnId: clinicEmails },
    ),
  );
  await actions.createLiveList(
    'No email, call first',
    ruleGroup(
      { field: 'work_email', operator: 'is_empty', values: [] },
      { field: 'phone', operator: 'is_not_empty', values: [] },
    ),
  );
  await actions.createLiveList(
    'Verified emails, every list',
    ruleGroup({ field: 'work_email', operator: 'is_not_empty', values: [] }),
  );
  await indexWorkspaceChanges(database, { workspaceId });
  await actions.lookUp(
    { listId: operations, found: 13, missed: 0, credits: 184 },
    { columnId: await actions.addEmails(operations) },
  );
  for (const digit of ['1', '2', '3']) {
    await addToDoNotContact(database, {
      workspaceId,
      leadKeys: [{ kind: 'email', key: `opted-out-${digit}@example.com` }],
    });
  }
  await indexWorkspaceChanges(database, { workspaceId });
  return { clinics, food, freight, operations, tradeShow };
}

export async function prepareLists(
  database: Database,
  { name, organizationId }: z.output<typeof listScenarioSchema> & { organizationId: string },
) {
  await removeWorkspace(database, { organizationId, at: new Date() });
  await claimDataSource(database, { mode: name === 'off' ? 'off' : 'sample', at: new Date() });
  const workspaceId = await ensureWorkspace(database, {
    clerkOrganizationId: organizationId,
    monthlyAllowanceMicros: 10_000_000,
    findName: () => Promise.resolve('Kestrel Robotics'),
  });
  return name === 'filled' ? fillLists(database, workspaceId) : {};
}
