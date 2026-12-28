import type { SignalKind } from './tracked-signal.ts';
import type { FieldReference, LeafStep, WorkflowDefinition } from './workflow-definition.ts';

type HubspotMapping = Extract<LeafStep, { type: 'send_to_hubspot' }>['mapping'];
type MakeId = () => string;

export const workflowStarterSlugs = [
  'enrich-every-new-lead',
  'hand-verified-leads-to-sales',
  'keep-an-ad-audience-up-to-date',
  'reach-companies-that-view-your-pricing',
  'win-stores-that-start-using-a-tool',
] as const;
export type WorkflowStarterSlug = (typeof workflowStarterSlugs)[number];

export const workflowStarterNames: Record<WorkflowStarterSlug, string> = {
  'enrich-every-new-lead': 'Enrich every new lead',
  'hand-verified-leads-to-sales': 'Hand verified leads to sales',
  'keep-an-ad-audience-up-to-date': 'Keep an ad audience up to date',
  'reach-companies-that-view-your-pricing': 'Reach companies that view your pricing',
  'win-stores-that-start-using-a-tool': 'Win stores that start using a tool',
};

export type StarterSignal = { id: string; kind: SignalKind };

const starterSignalKinds: Partial<Record<WorkflowStarterSlug, SignalKind>> = {
  'reach-companies-that-view-your-pricing': 'page_viewed',
  'win-stores-that-start-using-a-tool': 'technology_changed',
};

const name = { kind: 'field', field: 'name' } as const satisfies FieldReference;
const company = { kind: 'field', field: 'company' } as const satisfies FieldReference;
const workEmail = { kind: 'field', field: 'work_email' } as const satisfies FieldReference;

export const defaultHubspotMapping: HubspotMapping = [
  { property: 'email', label: 'Email', source: workEmail, fixed: null },
  {
    property: 'firstname',
    label: 'First name',
    source: { kind: 'field', field: 'first_name' },
    fixed: null,
  },
  {
    property: 'lastname',
    label: 'Last name',
    source: { kind: 'field', field: 'last_name' },
    fixed: null,
  },
  { property: 'company', label: 'Company', source: company, fixed: null },
  {
    property: 'jobtitle',
    label: 'Job title',
    source: { kind: 'field', field: 'job_title' },
    fixed: null,
  },
  { property: 'phone', label: 'Phone', source: { kind: 'field', field: 'phone' }, fixed: null },
];

const builders: Record<
  WorkflowStarterSlug,
  (makeId: MakeId) => Pick<WorkflowDefinition, 'start' | 'steps'>
> = {
  'enrich-every-new-lead': (makeId) => ({
    start: { type: 'lead_joins_list', sheetId: null },
    steps: [
      {
        id: makeId(),
        type: 'find',
        output: 'work_email',
        inputs: { name, company },
        skipWhenFilled: true,
      },
      {
        id: makeId(),
        type: 'if_else',
        join: 'and',
        rules: [
          {
            id: makeId(),
            field: workEmail,
            operator: 'is',
            value: { kind: 'state', state: 'empty' },
          },
        ],
        yes: [
          {
            id: makeId(),
            type: 'find',
            output: 'phone_number',
            inputs: { name, company },
            skipWhenFilled: true,
          },
        ],
        no: [],
      },
    ],
  }),
  'hand-verified-leads-to-sales': (makeId) => ({
    start: { type: 'value_found', output: 'work_email', sheetId: null, verifiedOnly: true },
    steps: [{ id: makeId(), type: 'send_to_hubspot', mapping: defaultHubspotMapping }],
  }),
  'keep-an-ad-audience-up-to-date': (makeId) => ({
    start: {
      type: 'schedule',
      sheetId: null,
      every: { unit: 'day' },
      time: '06:00',
      leads: 'all',
    },
    steps: [{ id: makeId(), type: 'add_to_audience', audienceId: null, removeWhenLeft: true }],
  }),
  'reach-companies-that-view-your-pricing': (makeId) => ({
    start: { type: 'signal_happens', sheetId: null, signalId: null },
    steps: [
      {
        id: makeId(),
        type: 'find',
        output: 'work_email',
        inputs: { name, company },
        skipWhenFilled: true,
      },
      {
        id: makeId(),
        type: 'post_to_slack',
        channel: null,
        each: 'lead',
        message: '{{company}} looks at your pricing. {{name}} {{work_email}}',
      },
    ],
  }),
  'win-stores-that-start-using-a-tool': (makeId) => ({
    start: { type: 'signal_happens', sheetId: null, signalId: null },
    steps: [
      {
        id: makeId(),
        type: 'if_else',
        join: 'and',
        rules: [
          {
            id: makeId(),
            field: workEmail,
            operator: 'is_not',
            value: { kind: 'state', state: 'empty' },
          },
        ],
        yes: [{ id: makeId(), type: 'send_to_hubspot', mapping: defaultHubspotMapping }],
        no: [
          {
            id: makeId(),
            type: 'post_to_slack',
            channel: null,
            each: 'lead',
            message: '{{company}} {{company_domain}} {{phone}}',
          },
        ],
      },
    ],
  }),
};

function chooseSignal(
  slug: WorkflowStarterSlug,
  start: WorkflowDefinition['start'],
  signals: readonly StarterSignal[],
): WorkflowDefinition['start'] {
  const signal = signals.find(({ kind }) => kind === starterSignalKinds[slug]);
  return start?.type === 'signal_happens' && signal !== undefined
    ? { ...start, signalId: signal.id }
    : start;
}

export function createStarter(
  slug: WorkflowStarterSlug,
  {
    timeZone,
    makeId,
    signals = [],
  }: { timeZone: string; makeId: MakeId; signals?: readonly StarterSignal[] },
): { name: string; definition: WorkflowDefinition } {
  const { start, steps } = builders[slug](makeId);
  return {
    name: workflowStarterNames[slug],
    definition: { schema: 1, timeZone, start: chooseSignal(slug, start, signals), steps },
  };
}
