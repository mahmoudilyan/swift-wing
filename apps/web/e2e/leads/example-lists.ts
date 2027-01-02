import { companyOutputs, storeFields, toMicros } from '@swift-wing/shared';
import type {
  DataSourceStatus,
  EnrichmentOptions,
  ImportCheck,
  ImportResult,
  Lead,
  LeadDetail,
  ListColumn,
  ListHead,
  RunEstimate,
  RunRecord,
  RunSummary,
  WorkspaceSummary,
} from '@swift-wing/shared';
import type { Answers } from './example-api.ts';
import { changeCells, exampleLeads, idOf, leadCount } from './example-leads.ts';

const listId = idOf(4, 1);
export const listName = 'Operations leaders, spring outbound';
export const listAddress = `/lists/${listId}`;
export const emailColumnId = idOf(2, 4);
const phoneColumnId = idOf(2, 5);
export const ruthId = idOf(1, 5);

const allowanceMicros = 100_000_000;
export const usage = { spentMicros: 56_530_000, allowanceMicros };
export const usedUp = { spentMicros: allowanceMicros, allowanceMicros };

export function makeColumn(key: number, change: Partial<ListColumn>): ListColumn {
  return {
    id: idOf(2, key),
    key,
    name: `Column ${key}`,
    kind: 'text',
    field: null,
    width: 180,
    output: null,
    failedCount: 0,
    progress: null,
    ...change,
  };
}

export const textColumns = [
  makeColumn(1, { name: 'Name', field: 'name' }),
  makeColumn(2, { name: 'Company', field: 'company' }),
  makeColumn(3, { name: 'Job title', field: 'job_title' }),
];

export const emailColumn = makeColumn(4, {
  name: 'Work email',
  field: 'work_email',
  kind: 'waterfall',
  output: 'work_email',
  failedCount: 1,
  progress: { state: 'active', done: 15, total: leadCount, found: 13 },
});

const phoneColumn = makeColumn(5, {
  name: 'Phone',
  field: 'phone',
  kind: 'waterfall',
  output: 'phone_number',
  failedCount: 2,
  progress: { state: 'active', done: 14, total: leadCount, found: 10 },
});

export function makeRun(change: Partial<RunSummary> = {}): RunSummary {
  return {
    id: idOf(3, 1),
    revision: 1,
    columnId: emailColumnId,
    columnName: 'Work email',
    output: 'work_email',
    status: 'running',
    pauseReason: null,
    leadCount,
    doneCount: 15,
    found: 13,
    noMatch: 1,
    failed: 1,
    skipped: 0,
    spentMicros: 92_000,
    limitMicros: 200_000,
    createdAt: '2026-12-23T16:05:00.000Z',
    finishedAt: null,
    ...change,
  };
}

function makePhoneRun(change: Partial<RunSummary> = {}) {
  return makeRun({
    id: idOf(3, 2),
    columnId: phoneColumnId,
    columnName: 'Phone',
    output: 'phone_number',
    doneCount: 14,
    found: 10,
    noMatch: 2,
    failed: 2,
    ...change,
  });
}

export function makeBar(change: Partial<RunSummary> = {}) {
  return { runs: [makeRun(change), makePhoneRun(change)], leadCount, doneCount: 13 };
}

export function makeHead(change: Partial<ListHead> = {}): ListHead {
  return {
    id: listId,
    name: listName,
    source: 'csv',
    isLive: false,
    isEnrichmentAvailable: true,
    leadCount,
    signalLeadCount: 0,
    build: null,
    columns: [...textColumns, emailColumn, phoneColumn],
    runBar: makeBar(),
    usage,
    ...change,
  };
}

export const queuedLeads = changeCells((cell) =>
  cell.status === 'looking_up' ? { ...cell, status: 'queued' } : cell,
);

export function makeWorkspace(change: Partial<WorkspaceSummary> = {}): WorkspaceSummary {
  return {
    id: idOf(5, 1),
    name: 'Kestrel Robotics',
    plan: { name: 'Growth' },
    credits: {
      monthly: 10_000,
      total: 10_000,
      left: 4347,
      used: 5653,
      next: 10_000,
      renewsOn: '2027-01-01',
    },
    hasActiveRun: true,
    canBuyCredits: true,
    buyingBlock: null,
    accountProblem: null,
    ...change,
  };
}

const live: DataSourceStatus = { mode: 'live', isSample: false };

export function answerShell(
  workspace: WorkspaceSummary = makeWorkspace(),
  dataSource: DataSourceStatus = live,
): Answers {
  return {
    'GET /workspace': { body: workspace },
    'GET /data-source': { body: dataSource },
    'GET /lists': { body: { lists: [], listCount: 0 } },
  };
}

export function answerList(head: ListHead, leads: readonly Lead[] = exampleLeads): Answers {
  const { build, columns, leadCount: count, runBar, signalLeadCount } = head;
  return {
    ...answerShell(),
    [`GET /lists/${head.id}`]: { body: head },
    [`GET /lists/${head.id}/rows`]: { body: { leads, matchCount: leads.length } },
    [`GET /lists/${head.id}/live`]: {
      body: {
        leads: [],
        leadCount: count,
        signalLeadCount,
        build,
        columns,
        runBar,
        usage: head.usage,
      },
    },
  };
}

export const ruthDetail: LeadDetail = {
  lead: exampleLeads[4] ?? never('Ruth'),
  leadCount,
  lookups: [
    {
      columnId: emailColumnId,
      value: 'ruth@ospreytile.co',
      verification: 'verified',
      source: 'TryKitt',
      note: null,
      lastFailed: false,
      inputs: [
        { label: 'Name', value: 'Ruth Okafor' },
        { label: 'Company domain', value: 'ospreytile.co' },
      ],
      milliseconds: 2900,
      costMicros: 9000,
    },
  ],
};

function never(name: string): never {
  throw new Error(`${name} is missing`);
}

export const enrichmentOptions: EnrichmentOptions = {
  options: [
    {
      output: 'work_email',
      isTaken: true,
      maximumMicros: 9000,
      withoutAnswerMicros: 0,
      leftOutCount: 0,
      inputs: ['name', 'company'],
    },
    {
      output: 'phone_number',
      isTaken: true,
      maximumMicros: 15_000,
      withoutAnswerMicros: 0,
      leftOutCount: 0,
      inputs: ['name', 'company'],
    },
    {
      output: 'company_domain',
      isTaken: false,
      maximumMicros: 6000,
      withoutAnswerMicros: 0,
      leftOutCount: 0,
      inputs: ['company'],
    },
    {
      output: 'job_title',
      isTaken: false,
      maximumMicros: 4000,
      withoutAnswerMicros: 0,
      leftOutCount: 0,
      inputs: ['name', 'company'],
    },
    {
      output: 'personal_email',
      isTaken: false,
      maximumMicros: 0,
      withoutAnswerMicros: 0,
      leftOutCount: 1,
      inputs: ['linkedin_url'],
    },
    ...storeFields.map((output) => ({
      ...{ output, isTaken: false, maximumMicros: 0, withoutAnswerMicros: 0, leftOutCount: 0 },
      inputs: ['domain' as const],
    })),
    ...companyOutputs.map((output) => ({
      ...{ output, isTaken: false, maximumMicros: 740 },
      withoutAnswerMicros: output.endsWith('_followers') ? 0 : 740,
      leftOutCount: 0,
      inputs: ['domain' as const],
    })),
  ],
  columns: textColumns.map(({ field, id, name }) => ({ id, name, field })),
};

export const estimate: RunEstimate = {
  scopeCount: leadCount,
  runCount: 104,
  heldCount: 0,
  counts: { failed: 1, notFound: 1, found: 13, typed: 2 },
  perLeadMicros: 9000,
  withoutAnswerMicros: 0,
  mostMicros: 936_000,
  defaultLimitMicros: 500_000,
  usage,
};

const withoutAgreement = {
  holdsAnswers: false,
  holdsDates: false,
  noCount: 0,
  refusalCount: 0,
  unclearDate: null,
};

export const importCheck: ImportCheck = {
  rowCount: 1,
  columns: [
    {
      index: 0,
      header: 'Name',
      example: 'Judith Whitlock',
      target: { kind: 'field', field: 'name' },
      ...withoutAgreement,
    },
    {
      index: 1,
      header: 'Company',
      example: 'Alder & Rowe',
      target: { kind: 'field', field: 'company' },
      ...withoutAgreement,
    },
  ],
};

export const importResult: ImportResult = {
  listId,
  listName,
  fileName: 'one.csv',
  importedCount: 1,
  rejectedCount: 0,
  datedCount: 0,
  unreadDateCount: 0,
  unansweredCount: 0,
  refusedCount: 0,
  keptDateCount: 0,
  takenDateCount: 0,
  updatedCount: 0,
  canDownload: false,
  rejections: [],
};

type HistoryRow = readonly [
  createdAt: string,
  sheetName: string,
  change: Partial<RunRecord>,
  credits: number,
];

const phone = { columnName: 'Phone', output: 'phone_number' } as const;
const done = { status: 'finished', failed: 8, noMatch: 16 } as const;

const history: readonly HistoryRow[] = [
  [
    '2026-12-23T16:05:00.000Z',
    'Clinic owners, north west',
    { ...done, doneCount: 120, found: 96, limitMicros: 800_000 },
    58.7,
  ],
  [
    '2026-12-22T11:32:00.000Z',
    'Clinic owners, north west',
    { ...phone, status: 'stopped', doneCount: 64 },
    31,
  ],
  [
    '2026-12-19T09:48:00.000Z',
    'Freight buyers',
    { status: 'ended', doneCount: 210, leadCount: 400 },
    100,
  ],
  [
    '2026-12-12T10:20:00.000Z',
    'Trade show contacts',
    { ...done, ...phone, doneCount: 86, leadCount: 86 },
    64.2,
  ],
  [
    '2026-12-12T10:02:00.000Z',
    'Trade show contacts',
    { ...done, doneCount: 86, leadCount: 86 },
    43,
  ],
];

export const makeRecord = (change: Partial<RunRecord> = {}): RunRecord => ({
  ...makeRun(),
  sheetId: listId,
  sheetName: listName,
  ...change,
});

export const exampleRuns = history.map(([createdAt, sheetName, change, credits], index) =>
  makeRecord({
    id: idOf(3, index + 11),
    createdAt,
    spentMicros: toMicros(credits),
    sheetName,
    ...change,
  }),
);

export const historyDay = new Date('2026-12-23T17:00:00.000Z');

export function answerRuns(runs: readonly RunRecord[] = exampleRuns): Answers {
  return {
    ...answerShell(makeWorkspace({ hasActiveRun: false })),
    'GET /runs': { body: { runs, runCount: runs.length } },
    ...Object.fromEntries(runs.map((run) => [`GET /runs/${run.id}`, { body: run }])),
  };
}
