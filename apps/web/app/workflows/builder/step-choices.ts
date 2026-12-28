import {
  defaultHubspotMapping,
  formatLeadPrice,
  lookupOutputs,
  workflowStartTypes,
} from '@swift-wing/shared';
import type {
  LookupOutput,
  WorkflowDefinition,
  WorkflowOptions,
  WorkflowStart,
  WorkflowStep,
} from '@swift-wing/shared';
import { findLookupLook, findStartLook, findStepLook } from '../step-looks.ts';
import type { StepLook } from '../step-looks.ts';

export type StepKind = LookupOutput | Exclude<WorkflowStep['type'], 'find'>;
type StepOption = StepLook & {
  kind: StepKind;
  name: string;
  note: string;
  isSetUp: boolean;
};
export type StepGroup = { title: string; choices: StepOption[] };

const notSetUp = 'Not set up on this server';
const name = { kind: 'field', field: 'name' } as const;
const company = { kind: 'field', field: 'company' } as const;

const findNames: Record<LookupOutput, string> = {
  work_email: 'Find work email',
  phone_number: 'Find phone',
  company_domain: 'Find company domain',
  job_title: 'Find job title',
};

function isLookup(kind: StepKind): kind is LookupOutput {
  return lookupOutputs.some((output) => output === kind);
}

export function createStep(kind: StepKind, makeId: () => string): WorkflowStep {
  const id = makeId();
  if (isLookup(kind)) {
    const inputs = kind === 'company_domain' ? { company } : { name, company };
    return { id, type: 'find', output: kind, inputs, skipWhenFilled: true };
  }
  switch (kind) {
    case 'if_else':
      return { id, type: kind, join: 'and', rules: [createRule(makeId)], yes: [], no: [] };
    case 'wait':
      return { id, type: kind, until: { kind: 'duration', amount: 1, unit: 'days' } };
    case 'add_to_audience':
      return { id, type: kind, audienceId: null, removeWhenLeft: false };
    case 'send_to_hubspot':
      return { id, type: kind, mapping: defaultHubspotMapping };
    case 'post_to_slack':
      return { id, type: kind, channel: null, each: 'group', message: '' };
    case 'call_webhook':
      return { id, type: kind, url: '' };
    case 'change_list':
      return { id, type: kind, action: 'add', sheetId: null };
  }
}

export function createRule(makeId: () => string) {
  return {
    id: makeId(),
    field: { kind: 'field', field: 'job_title' },
    operator: 'is_not',
    value: { kind: 'state', state: 'empty' },
  } as const;
}

type Choice = readonly [kind: Exclude<StepKind, LookupOutput>, name: string, note: string];

const decisions: readonly Choice[] = [
  ['if_else', 'If / else', 'Two ways on, by your rules'],
  ['wait', 'Wait', 'For a time, or until a day'],
];

const destinations: readonly Choice[] = [
  ['add_to_audience', 'Add to ad audience', 'LinkedIn, Meta or Google Ads'],
  ['send_to_hubspot', 'Send to HubSpot', 'Create or update a contact'],
  ['post_to_slack', 'Post to Slack', 'One message, or one a lead'],
  ['call_webhook', 'Call a webhook', 'Sends the lead as JSON'],
  ['change_list', 'Add to list', 'Or take out of one'],
];

export function isStepSetUp(kind: StepKind, options: WorkflowOptions) {
  if (isLookup(kind)) {
    return options.find[kind].setUp;
  }
  const { accounts, ads, webhooks } = options;
  const setUp: Partial<Record<StepKind, boolean>> = {
    add_to_audience: ads.state !== 'not_set_up',
    send_to_hubspot: accounts.hubspot.state !== 'not_set_up',
    post_to_slack: accounts.slack.state !== 'not_set_up',
    call_webhook: webhooks.setUp,
  };
  return setUp[kind] ?? true;
}

export function listStepChoices(options: WorkflowOptions, search = ''): StepGroup[] {
  const makeExample = () => '';
  const describe = (choices: readonly Choice[]) =>
    choices.map(([kind, choiceName, note]) => ({
      kind,
      name: choiceName,
      note,
      ...findStepLook(createStep(kind, makeExample)),
    }));
  const groups = [
    {
      title: 'Look up',
      choices: lookupOutputs.map((kind) => ({
        kind,
        name: findNames[kind],
        note: formatLeadPrice(options.find[kind]),
        ...findLookupLook(kind),
      })),
    },
    { title: 'Decide', choices: describe(decisions) },
    { title: 'Send on', choices: describe(destinations) },
  ];
  const wanted = search.trim().toLowerCase();
  return groups
    .map(({ choices, title }) => ({
      title,
      choices: choices
        .map((choice) => {
          const isSetUp = isStepSetUp(choice.kind, options);
          return { ...choice, isSetUp, note: isSetUp ? choice.note : notSetUp };
        })
        .filter((choice) => `${choice.name}\n${choice.note}`.toLowerCase().includes(wanted)),
    }))
    .filter(({ choices }) => choices.length > 0);
}

export type StartType = WorkflowStart['type'];
export type StartOption = StepLook & { type: StartType; name: string; note: string };

const startWords: Record<StartType, { name: string; note: string }> = {
  lead_joins_list: { name: 'A lead joins a list', note: 'By import, search or a live list' },
  value_found: { name: 'A value is found', note: 'In an enrichment column you pick' },
  lookup_finds_nothing: { name: 'A lookup finds nothing', note: 'No email, phone or other value' },
  schedule: { name: 'On a schedule', note: 'Every day, week or month' },
  by_hand: { name: 'By hand', note: 'From a list, on the leads you select' },
  signal_happens: { name: 'A signal comes in', note: 'A visit, a sent form or a new tool' },
};
const leadEvents: readonly StartType[] = [
  'lead_joins_list',
  'value_found',
  'lookup_finds_nothing',
  'signal_happens',
];

export function listStartChoices(): { title: string; choices: StartOption[] }[] {
  const choices = workflowStartTypes.map((type) => ({
    type,
    ...findStartLook(type),
    ...startWords[type],
  }));
  return [
    {
      title: 'Something happens to a lead',
      choices: choices.filter(({ type }) => leadEvents.includes(type)),
    },
    { title: 'You decide when', choices: choices.filter(({ type }) => !leadEvents.includes(type)) },
  ];
}

export function createStart(type: StartType, previous: WorkflowDefinition['start']): WorkflowStart {
  if (previous?.type === type) {
    return previous;
  }
  return type === 'signal_happens'
    ? { type, sheetId: null, signalId: null }
    : createListStart(type, previous?.sheetId ?? null);
}

function createListStart(
  type: Exclude<StartType, 'signal_happens'>,
  sheetId: string | null,
): WorkflowStart {
  switch (type) {
    case 'lead_joins_list':
    case 'by_hand':
      return { type, sheetId };
    case 'value_found':
      return { type, sheetId, output: 'work_email', verifiedOnly: false };
    case 'lookup_finds_nothing':
      return { type, sheetId, output: 'work_email' };
    case 'schedule':
      return { type, sheetId, every: { unit: 'day' }, time: '06:00', leads: 'all' };
  }
}
