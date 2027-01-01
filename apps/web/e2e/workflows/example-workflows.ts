import { creditStepMicros } from '@swift-wing/shared';
import type {
  WorkflowDefinition,
  WorkflowDetail,
  WorkflowFailures,
  WorkflowList,
  WorkflowOptions,
  WorkflowState,
  WorkflowStatistics,
  WorkflowSummary,
  WorkflowTest,
} from '@swift-wing/shared';
import type { Answers } from '../leads/example-api.ts';
import { idOf } from '../leads/example-leads.ts';
import { answerShell } from '../leads/example-lists.ts';

export const now = new Date('2026-12-23T16:12:00Z');

export const workflowId = idOf(6, 1);
export const workflowAddress = `/workflows/${workflowId}`;
export const clinicsId = idOf(7, 1);
const callFirstId = idOf(7, 2);
const audienceId = idOf(8, 1);

export const steps = {
  email: idOf(9, 1),
  fork: idOf(9, 2),
  audience: idOf(9, 3),
  hubspot: idOf(9, 4),
  phone: idOf(9, 5),
  list: idOf(9, 6),
};
const rules = { verified: idOf(9, 101), title: idOf(9, 102) };

const name = { kind: 'field', field: 'name' } as const;
const company = { kind: 'field', field: 'company' } as const;
const workEmail = { kind: 'field', field: 'work_email' } as const;

export const definition: WorkflowDefinition = {
  schema: 1,
  timeZone: 'Europe/London',
  start: { type: 'lead_joins_list', sheetId: clinicsId },
  steps: [
    {
      id: steps.email,
      type: 'find',
      output: 'work_email',
      inputs: { name, company },
      skipWhenFilled: true,
    },
    {
      id: steps.fork,
      type: 'if_else',
      join: 'and',
      rules: [
        {
          id: rules.verified,
          field: workEmail,
          operator: 'is',
          value: { kind: 'state', state: 'verified' },
        },
        {
          id: rules.title,
          field: { kind: 'field', field: 'job_title' },
          operator: 'is_not',
          value: { kind: 'state', state: 'empty' },
        },
      ],
      yes: [
        { id: steps.audience, type: 'add_to_audience', audienceId, removeWhenLeft: false },
        {
          id: steps.hubspot,
          type: 'send_to_hubspot',
          mapping: [{ property: 'email', label: 'Email', source: workEmail, fixed: null }],
        },
      ],
      no: [
        {
          id: steps.phone,
          type: 'find',
          output: 'phone_number',
          inputs: { name, company },
          skipWhenFilled: true,
        },
        { id: steps.list, type: 'change_list', action: 'add', sheetId: callFirstId },
      ],
    },
  ],
};

const quiet = { reason: null, failedStepId: null, leadCount: 0, onTheirWay: 0 };

function finishedAt(at: string): WorkflowState {
  return { ...quiet, kind: 'finished', at };
}

const lastFinishedAt = '2026-12-23T16:07:30.000Z';
const everybody = { reached: 120, yes: 0, no: 0, failed: 0 };
const yes = { ...everybody, reached: 96 };
const no = { ...everybody, reached: 24 };

export const statistics: WorkflowStatistics = {
  started: 120,
  finished: 120,
  creditMicros: 897_000,
  lastFinishedAt,
  nextWakeAt: null,
  steps: {
    [steps.email]: everybody,
    [steps.fork]: { ...everybody, yes: 96, no: 24 },
    [steps.audience]: yes,
    [steps.hubspot]: yes,
    [steps.phone]: no,
    [steps.list]: no,
  },
};

export function makeWorkflow(change: Partial<WorkflowDetail> = {}): WorkflowDetail {
  return {
    id: workflowId,
    name: 'Enrich and route new leads',
    enabled: true,
    version: 3,
    definition,
    state: finishedAt(lastFinishedAt),
    problems: [],
    statistics,
    ...change,
  };
}

export const failedWorkflow = makeWorkflow({
  state: {
    kind: 'failed',
    reason: 'HubSpot needs a country',
    failedStepId: steps.hubspot,
    leadCount: 6,
    onTheirWay: 0,
    at: lastFinishedAt,
  },
  statistics: {
    ...statistics,
    finished: 90,
    steps: { ...statistics.steps, [steps.hubspot]: { ...yes, failed: 6 } },
  },
});

const stoppedLeads = [
  ['Helen Strand', 'Brookfield Physio'],
  ['Imran Qureshi', 'Lune Valley Dental'],
  ['Moira Tattersall', 'Fylde Eye Clinic'],
  ['Gwen Pryce', 'Marple Vets'],
  ['Adebayo Coker', 'Salford Skin Clinic'],
  ['Rosalind Hesketh', 'Ormskirk Orthodontics'],
] as const;

const failures: WorkflowFailures = {
  reached: 96,
  failed: 6,
  reasons: [
    {
      code: 'missing_property',
      detail: { property: 'country', label: 'country' },
      count: 6,
    },
  ],
  leads: stoppedLeads.map(([leadName, leadCompany], index) => ({
    enrollmentId: idOf(9, index + 201),
    sheetId: clinicsId,
    rowId: idOf(9, index + 301),
    name: leadName,
    company: leadCompany,
    code: 'missing_property',
  })),
};

function makePrice(tenthsOfCredit: number, exact = false) {
  return { priceMicros: tenthsOfCredit * creditStepMicros, exact, setUp: true };
}

export function makeOptions(change: Partial<WorkflowOptions> = {}): WorkflowOptions {
  return {
    isSample: false,
    lists: [
      { id: clinicsId, name: 'Clinic owners, north west', live: false, columns: [] },
      { id: callFirstId, name: 'No email, call first', live: false, columns: [] },
      { id: idOf(7, 3), name: 'Everybody with an email', live: true, columns: [] },
    ],
    audiences: [
      {
        id: audienceId,
        name: 'Verified contacts',
        platforms: [
          { platform: 'linkedin', state: 'connected' },
          { platform: 'meta', state: 'connected' },
        ],
      },
    ],
    signals: [],
    find: {
      work_email: makePrice(9),
      phone_number: makePrice(15),
      company_domain: makePrice(6),
      job_title: makePrice(4, true),
    },
    accounts: {
      hubspot: {
        state: 'connected',
        name: 'Kestrel Robotics',
        since: null,
        readsCompanies: true,
      },
      slack: { state: 'connected', name: 'Kestrel', since: null },
    },
    ads: { state: 'connected' },
    webhooks: { setUp: true, allowsPrivate: false, signingSecret: 'whsec_example' },
    plan: { left: 4347 },
    ...change,
  };
}

const finishedTest: WorkflowTest = {
  id: idOf(9, 401),
  status: 'finished',
  lead: { name: 'Helen Strand', company: 'Brookfield Physio' },
  milliseconds: 3400,
  creditMicros: 9000,
  steps: [
    {
      stepId: steps.email,
      outcome: 'found_verified',
      value: 'h.strand@brookfieldphysio.com',
      branch: null,
      decidedByRuleId: null,
      creditMicros: 9000,
    },
    {
      stepId: steps.fork,
      outcome: 'decided',
      value: null,
      branch: 'yes',
      decidedByRuleId: rules.verified,
      creditMicros: 0,
    },
    {
      stepId: steps.audience,
      outcome: 'would_join',
      value: null,
      branch: null,
      decidedByRuleId: null,
      creditMicros: 0,
    },
    {
      stepId: steps.hubspot,
      outcome: 'not_sent',
      value: null,
      branch: null,
      decidedByRuleId: null,
      creditMicros: 0,
    },
  ],
};

export const testAddress = `/workflow-tests/${finishedTest.id}`;
export { finishedTest };

export function answerWorkflow(
  workflow: WorkflowDetail = makeWorkflow(),
  options: WorkflowOptions = makeOptions(),
): Answers {
  return {
    ...answerShell(),
    [`GET ${workflowAddress}`]: { body: workflow },
    'GET /workflow-options': { body: options },
    'GET /workflow-options/leads': {
      body: stoppedLeads.map(([leadName, leadCompany], index) => ({
        rowId: idOf(9, index + 301),
        name: leadName,
        company: leadCompany,
      })),
    },
    'GET /workflow-options/slack-channels': {
      body: [
        { id: 'C1', name: 'sales' },
        { id: 'C2', name: 'new-leads' },
      ],
    },
    'GET /workflow-options/hubspot-properties': {
      body: [
        { name: 'email', label: 'Email' },
        { name: 'country', label: 'Country' },
        { name: 'city', label: 'City' },
      ],
    },
    [`GET ${workflowAddress}/steps/${steps.hubspot}/failures`]: { body: failures },
    'POST /workflow-tests': { body: { id: finishedTest.id } },
    [`GET ${testAddress}`]: { body: finishedTest },
  };
}

function makeSummary(key: number, change: Partial<WorkflowSummary>): WorkflowSummary {
  return {
    id: idOf(6, key),
    name: `Workflow ${key}`,
    startsWhen: 'Started by hand',
    enabled: true,
    state: { ...quiet, kind: 'not_run', at: null },
    leadCount: 0,
    creditMicros: 0,
    ...change,
  };
}

const summaries = [
  makeSummary(1, {
    name: 'Enrich and route new leads',
    startsWhen: 'A lead joins Clinic owners',
    state: finishedAt(lastFinishedAt),
    leadCount: 120,
    creditMicros: 897_000,
  }),
  makeSummary(2, {
    name: 'Keep ad audiences fresh',
    startsWhen: 'Every day at 06:00',
    state: finishedAt('2026-12-23T06:00:20.000Z'),
    leadCount: 2838,
  }),
  makeSummary(3, {
    name: 'Call the ones with no email',
    startsWhen: 'A work email lookup finds nothing',
    state: {
      kind: 'failed',
      reason: 'Slack signed out',
      failedStepId: idOf(9, 9),
      leadCount: 3,
      onTheirWay: 0,
      at: lastFinishedAt,
    },
    leadCount: 41,
  }),
  makeSummary(4, {
    name: 'Weekly handover to sales',
    startsWhen: 'Every Monday at 08:00',
    state: finishedAt('2026-12-21T08:02:00.000Z'),
    leadCount: 325,
  }),
  makeSummary(5, {
    name: 'Tidy up after a trade show',
    enabled: false,
    state: finishedAt('2026-12-12T10:00:00.000Z'),
    leadCount: 86,
  }),
];

export function makeList(workflows: WorkflowSummary[] = summaries): WorkflowList {
  return {
    total: workflows.length,
    inUse: workflows.filter(({ enabled }) => enabled).length,
    matching: workflows.length,
    workflows,
  };
}

export function answerWorkflows(list: WorkflowList = makeList()): Answers {
  return {
    ...answerShell(),
    'GET /workflows': { body: list },
    'GET /workflow-options': { body: makeOptions() },
  };
}
