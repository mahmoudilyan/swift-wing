import { expect, test } from 'vitest';
import { findWorkflowProblems } from './find-workflow-problems.ts';
import type { WorkflowContext } from './workflow-context.ts';
import type {
  FieldReference,
  IfElseStep,
  LeafStep,
  WorkflowDefinition,
  WorkflowRule,
  WorkflowStep,
} from './workflow-definition.ts';

let count = 0;

function createId() {
  count += 1;
  return `0193b4c0-0000-7000-8000-${String(count).padStart(12, '0')}`;
}

const listId = createId();
const liveListId = createId();
const otherListId = createId();
const audienceId = createId();
const columnId = createId();
const emailListId = createId();

const context: WorkflowContext = {
  now: new Date('2026-12-26T23:30:00Z'),
  isSample: false,
  lists: [
    {
      id: listId,
      name: 'Clinic owners',
      live: false,
      columns: [{ id: columnId, name: 'Notes', field: null, output: null }],
    },
    { id: liveListId, name: 'Live', live: true, columns: [] },
    { id: otherListId, name: 'Other', live: false, columns: [] },
    {
      id: emailListId,
      name: 'Emails',
      live: false,
      columns: [{ id: createId(), name: 'Email', field: 'work_email', output: 'work_email' }],
    },
  ],
  audiences: [
    { id: audienceId, name: 'Owners', platforms: [{ platform: 'google_ads', state: 'connected' }] },
  ],
  accounts: {
    hubspot: { state: 'connected', readsCompanies: true },
    slack: { state: 'connected' },
  },
  webhooks: { setUp: true, allowsPrivate: false },
};

const company: FieldReference = { kind: 'field', field: 'company' };
const name: FieldReference = { kind: 'field', field: 'name' };
const ownColumn: FieldReference = { kind: 'column', columnId };
const foreignColumn: FieldReference = { kind: 'column', columnId: createId() };

function find(change: Partial<Extract<LeafStep, { type: 'find' }>> = {}): LeafStep {
  return {
    id: createId(),
    type: 'find',
    output: 'work_email',
    inputs: { name, company },
    skipWhenFilled: true,
    ...change,
  };
}

function wait(until: Extract<LeafStep, { type: 'wait' }>['until']): LeafStep {
  return { id: createId(), type: 'wait', until };
}

function changeList(action: 'add' | 'take_out', sheetId: string | null): LeafStep {
  return { id: createId(), type: 'change_list', action, sheetId };
}

function webhook(url: string): LeafStep {
  return { id: createId(), type: 'call_webhook', url };
}

function slack(message: string, channel = { id: 'C1', name: 'sales' }): LeafStep {
  return { id: createId(), type: 'post_to_slack', channel, each: 'lead', message };
}

function hubspot(...mapping: Extract<LeafStep, { type: 'send_to_hubspot' }>['mapping']): LeafStep {
  const email = {
    property: 'email',
    label: 'Email',
    source: { kind: 'field', field: 'work_email' },
    fixed: null,
  } as const;
  return { id: createId(), type: 'send_to_hubspot', mapping: [email, ...mapping] };
}

function rule(change: Partial<WorkflowRule> = {}): WorkflowRule {
  return {
    id: createId(),
    field: { kind: 'field', field: 'job_title' },
    operator: 'is',
    value: { kind: 'state', state: 'empty' },
    ...change,
  };
}

const inHubspot = {
  field: { kind: 'hubspot' },
  value: { kind: 'state', state: 'known' },
} as const satisfies Partial<WorkflowRule>;

function ifElse(rules: WorkflowRule[], yes: WorkflowStep[] = []): IfElseStep {
  return { id: createId(), type: 'if_else', join: 'and', rules, yes, no: [] };
}

function define(steps: WorkflowStep[], start?: WorkflowDefinition['start']): WorkflowDefinition {
  return {
    schema: 1,
    timeZone: 'Asia/Tokyo',
    start: start === undefined ? { type: 'lead_joins_list', sheetId: listId } : start,
    steps,
  };
}

function problemsOf(step: WorkflowStep, change: Partial<WorkflowContext> = {}) {
  return findWorkflowProblems(define([step]), { ...context, ...change }).map(
    ({ stepId, blocks, message }) => {
      expect(stepId).toBe(step.id);
      return `${blocks}: ${message}`;
    },
  );
}

test('finds nothing wrong with a complete workflow', () => {
  const steps = [
    find({ inputs: { name, company: ownColumn } }),
    wait({ kind: 'weekday', weekday: 1, time: '08:00' }),
    { id: createId(), type: 'add_to_audience', audienceId, removeWhenLeft: true },
    hubspot({ property: 'country', label: 'Country', source: null, fixed: 'Germany' }),
    slack(`{{company}} {{column:${columnId}}}`),
    webhook('https://example.com/hook?token=1'),
    changeList('add', otherListId),
    ifElse([
      rule({ field: ownColumn }),
      rule({
        field: { kind: 'field', field: 'work_email' },
        value: { kind: 'state', state: 'verified' },
      }),
      rule({ operator: 'is_over', value: { kind: 'number', number: 200 } }),
    ]),
  ] satisfies WorkflowStep[];

  expect(findWorkflowProblems(define(steps), context)).toEqual([]);
});

test('asks for a start and a step', () => {
  expect(findWorkflowProblems(define([], null), context)).toEqual([
    { stepId: null, field: 'type', blocks: 'save', message: 'Choose a start' },
    { stepId: null, field: 'steps', blocks: 'save', message: 'Add a step' },
  ]);
});

test.each([
  [{ type: 'lead_joins_list', sheetId: null }, ['Choose a list']],
  [
    { type: 'schedule', sheetId: null, every: { unit: 'day' }, time: '06:00', leads: 'all' },
    ['Choose a list'],
  ],
  [{ type: 'by_hand', sheetId: null }, []],
  [
    { type: 'by_hand', sheetId: '0193b4c0-0000-7000-8000-ffffffffffff' },
    ['This list was deleted. Choose another.'],
  ],
] satisfies [WorkflowDefinition['start'], string[]][])(
  'checks the list of %j',
  (start, messages) => {
    const definition = define([wait({ kind: 'duration', amount: 1, unit: 'days' })], start);

    expect(findWorkflowProblems(definition, context).map(({ message }) => message)).toEqual(
      messages,
    );
  },
);

test('checks that the signal a workflow starts from still exists', () => {
  const signalId = createId();
  const findMessages = (id: string | null, signals?: { id: string; name: string }[]) => {
    const start = { type: 'signal_happens', sheetId: null, signalId: id } as const;
    const definition = define([wait({ kind: 'duration', amount: 1, unit: 'days' })], start);
    const known = signals === undefined ? context : { ...context, signals };
    return findWorkflowProblems(definition, known).map(({ message }) => message);
  };

  expect(findMessages(null, [])).toEqual([]);
  expect(findMessages(signalId)).toEqual([]);
  expect(findMessages(signalId, [{ id: signalId, name: 'Pricing visits' }])).toEqual([]);
  expect(findMessages(signalId, [])).toEqual(['This signal was deleted. Choose another.']);
});

test('refuses a time zone that does not exist', () => {
  const step = wait({ kind: 'date', date: '2020-01-01', time: '08:00' });

  expect(
    findWorkflowProblems({ ...define([step]), timeZone: 'Mars/Olympus' }, context),
  ).toMatchObject([{ stepId: null, field: 'timeZone' }]);
});

test('names the 51st step', () => {
  const steps = Array.from({ length: 51 }, () =>
    wait({ kind: 'duration', amount: 1, unit: 'days' }),
  );

  expect(findWorkflowProblems(define(steps.slice(1)), context)).toEqual([]);
  expect(findWorkflowProblems(define(steps), context)).toEqual([
    {
      stepId: steps.at(-1)?.id,
      field: 'steps',
      blocks: 'save',
      message: 'A workflow has 50 steps at most',
    },
  ]);
});

test('refuses an If / else 6 deep', () => {
  const nest = (depth: number): IfElseStep =>
    ifElse([rule()], depth === 1 ? [] : [nest(depth - 1)]);

  expect(findWorkflowProblems(define([nest(5)]), context)).toEqual([]);
  expect(findWorkflowProblems(define([nest(6)]), context)).toMatchObject([
    { message: 'An If / else can be 5 deep at most' },
  ]);
});

test('cannot read a repeated ID or steps after an If / else', () => {
  const step = find();
  const unreadable = [{ stepId: null, message: "This workflow can't be read. Reload the page." }];

  for (const steps of [
    [step, step],
    [ifElse([rule()]), step],
    [ifElse([rule({ id: step.id })], [step])],
  ]) {
    expect(findWorkflowProblems(define(steps), context)).toMatchObject(unreadable);
  }
});

test('checks where a lookup takes its inputs from', () => {
  expect(problemsOf(find({ inputs: {} }))).toEqual([
    'save: Choose where the name comes from',
    'save: Choose where the company comes from',
  ]);
  expect(problemsOf(find({ output: 'company_domain', inputs: {} }))).toEqual([
    'save: Choose where the company comes from',
  ]);
  expect(problemsOf(find({ inputs: { name: foreignColumn, company } }))).toEqual([
    "save: This column isn't in Clinic owners. Choose another.",
  ]);
});

test('needs no inputs when the list already has the column', () => {
  const start = { type: 'lead_joins_list', sheetId: emailListId } as const;

  expect(findWorkflowProblems(define([find({ inputs: {} })], start), context)).toEqual([]);
});

test('refuses a lookup after leads left the list', () => {
  const lookup = find();
  const left = {
    stepId: lookup.id,
    message: 'Leads have left the list by now. Move this step up.',
  };

  expect(
    findWorkflowProblems(
      define([changeList('take_out', listId), ifElse([rule()], [lookup])]),
      context,
    ),
  ).toMatchObject([left]);
  expect(
    findWorkflowProblems(define([changeList('take_out', otherListId), lookup]), context),
  ).toEqual([]);
});

test('accepts a column only when the start names its list', () => {
  const step = ifElse([rule({ field: ownColumn })]);

  expect(
    findWorkflowProblems(define([step], { type: 'by_hand', sheetId: null }), context),
  ).toMatchObject([{ message: "This column isn't in every list. Choose another." }]);
  expect(findWorkflowProblems(define([step], null), context)).toHaveLength(1);
});

test.each([
  [{ value: { kind: 'text', texts: [] } }, 'Choose a value'],
  [{ operator: 'is_over', value: { kind: 'number', number: null } }, 'Choose a value'],
  [{ value: { kind: 'state', state: 'verified' } }, 'Choose another value'],
  [{ operator: 'is_over', value: { kind: 'text', texts: ['a'] } }, 'Choose another value'],
  [{ operator: 'contains', value: { kind: 'state', state: 'empty' } }, 'Choose another value'],
  [{ operator: 'is', value: { kind: 'number', number: 5 } }, 'Choose another value'],
  [{ value: { kind: 'state', state: 'known' } }, 'Choose another value'],
  [{ field: { kind: 'hubspot' } }, 'Choose another value'],
  [{ ...inHubspot, operator: 'contains' }, 'Choose another value'],
] satisfies [Partial<WorkflowRule>, string][])('checks the rule %j', (change, message) => {
  expect(problemsOf(ifElse([rule(change)]))).toEqual([`save: ${message}`]);
});

test('asks for a rule', () => {
  expect(problemsOf(ifElse([]))).toEqual(['save: Add a rule']);
});

test('limits a wait, and compares its date in the time zone of the workflow', () => {
  const passed = ["save: Choose a day that hasn't passed"];
  const date = (day: string, time: string) => wait({ kind: 'date', date: day, time });

  expect(problemsOf(wait({ kind: 'duration', amount: 91, unit: 'days' }))).toEqual([
    'save: Wait 90 days at most',
  ]);
  expect(problemsOf(wait({ kind: 'duration', amount: 999, unit: 'hours' }))).toEqual([]);
  expect(problemsOf(date('2026-12-27', '08:30'))).toEqual(passed);
  expect(problemsOf(date('2026-12-27', '08:31'))).toEqual([]);
});

test('checks the audience and its account', () => {
  const step = (id: string | null): LeafStep => ({
    id: createId(),
    type: 'add_to_audience',
    audienceId: id,
    removeWhenLeft: false,
  });
  const signedOut = {
    id: audienceId,
    name: 'Owners',
    platforms: [
      { platform: 'linkedin', state: 'connected' },
      { platform: 'meta', state: 'signed_out' },
    ],
  } as const;

  expect(problemsOf(step(null))).toEqual(['save: Choose an audience']);
  expect(problemsOf(step(createId()))).toEqual(['save: Choose an audience']);
  expect(problemsOf(step(audienceId), { audiences: [signedOut] })).toEqual([
    "use: Meta isn't connected",
  ]);
});

test('checks the HubSpot mapping', () => {
  const country = { property: 'country', label: 'Country', source: null, fixed: null };

  expect(problemsOf({ id: createId(), type: 'send_to_hubspot', mapping: [] })).toEqual([
    'save: Choose what goes in Email',
  ]);
  expect(problemsOf(hubspot(country))).toEqual(['save: Choose what goes in Country']);
  expect(problemsOf(hubspot({ ...country, fixed: 'a' }, { ...country, fixed: 'b' }))).toEqual([
    'save: Choose what goes in Country',
  ]);
  expect(problemsOf(hubspot({ ...country, source: foreignColumn }))).toEqual([
    "save: This column isn't in Clinic owners. Choose another.",
  ]);
});

test('checks the Slack message and its columns', () => {
  const empty: LeafStep = {
    id: createId(),
    type: 'post_to_slack',
    channel: null,
    each: 'group',
    message: '',
  };

  expect(problemsOf(empty)).toEqual(['save: Choose a channel', 'save: Write a message']);
  expect(problemsOf(slack(`Hi {{column:${createId()}}}`))).toEqual([
    "save: This column isn't in Clinic owners. Choose another.",
  ]);
});

test('lets a workflow be saved, but not used, without its accounts', () => {
  const accounts = {
    hubspot: { state: 'not_connected', readsCompanies: false },
    slack: { state: 'signed_out' },
  } as const;

  expect(problemsOf(hubspot(), { accounts })).toEqual(["use: HubSpot isn't connected"]);
  expect(problemsOf(slack('Hi'), { accounts })).toEqual(["use: Slack isn't connected"]);
  expect(
    problemsOf(webhook('https://example.com'), {
      webhooks: { setUp: false, allowsPrivate: false },
    }),
  ).toEqual(["use: Webhooks aren't set up on this server"]);
});

test('asks an admin to sign in once more before a workflow may look in HubSpot', () => {
  const step = ifElse([rule(inHubspot)]);
  const { slack } = context.accounts;
  const problemsWith = (hubspot: WorkflowContext['accounts']['hubspot']) =>
    problemsOf(step, { accounts: { hubspot, slack } });

  expect(problemsOf(step)).toEqual([]);
  expect(problemsWith({ state: 'connected', readsCompanies: false })).toEqual([
    'use: An admin has to sign in to HubSpot once more',
  ]);
  expect(problemsWith({ state: 'signed_out', readsCompanies: true })).toEqual([
    "use: HubSpot isn't connected",
  ]);
  expect(problemsOf(step, { isSample: true })).toEqual([
    "use: Sample data can't be looked up in HubSpot",
  ]);
  expect(problemsOf(hubspot())).toEqual([]);
});

test.each([
  '',
  'example.com',
  'http://example.com',
  'ftp://example.com',
  'https://ada:secret@example.com',
  'https://127.0.0.1/hook',
  'https://2130706433/hook',
  'https://[::1]/hook',
])('refuses the webhook address %j', (url) => {
  expect(problemsOf(webhook(url))).toEqual(['save: Enter an address that starts with https://']);
});

test('accepts a private webhook address only where the server allows it', () => {
  const webhooks = { setUp: true, allowsPrivate: true };

  expect(problemsOf(webhook('http://127.0.0.1:4000/hook'), { webhooks })).toEqual([]);
  expect(problemsOf(webhook('ftp://127.0.0.1'), { webhooks })).toHaveLength(1);
});

test('checks the list to change', () => {
  expect(problemsOf(changeList('add', null))).toEqual(['save: Choose a list']);
  expect(problemsOf(changeList('take_out', liveListId))).toEqual(['save: Choose a list']);
  expect(problemsOf(changeList('add', listId))).toEqual(['save: Leads are already in this list']);
  expect(problemsOf(changeList('take_out', listId))).toEqual([]);
});

test('refuses a lookup in a live list, which gets no columns', () => {
  const start = { type: 'lead_joins_list', sheetId: liveListId } as const;

  expect(findWorkflowProblems(define([find()], start), context)).toMatchObject([
    { field: 'place', blocks: 'save' },
  ]);
});

test('does not let sample data be sent anywhere', () => {
  const sample = ["use: Sample data can't be sent anywhere"];

  expect(problemsOf(slack('Hi'), { isSample: true })).toEqual(sample);
  expect(problemsOf(webhook('https://example.com'), { isSample: true })).toEqual(sample);
  expect(problemsOf(find(), { isSample: true })).toEqual([]);
});
