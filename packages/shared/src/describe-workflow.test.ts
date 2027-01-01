import { expect, test } from 'vitest';
import {
  describeDecision,
  describeStart,
  describeStartsWhen,
  describeStep,
} from './describe-workflow.ts';
import { decideBranch } from './evaluate-rules.ts';
import type { LeadFacts } from './evaluate-rules.ts';
import type {
  IfElseStep,
  WorkflowField,
  WorkflowRule,
  WorkflowStart,
  WorkflowStep,
} from './workflow-definition.ts';

const id = '0193b4c0-0000-7000-8000-000000000001';
const sheetId = '0193b4c0-0000-7000-8000-000000000002';
const columnId = '0193b4c0-0000-7000-8000-000000000003';
const audienceId = '0193b4c0-0000-7000-8000-000000000004';
const names = {
  lists: [{ id: sheetId, name: 'Clinic owners', columns: [{ id: columnId, name: 'Notes' }] }],
  audiences: [{ id: audienceId, name: 'Owners' }],
  signals: [{ id, name: 'Pricing visits' }],
  find: {
    work_email: { priceMicros: 9000, exact: false },
    company_domain: { priceMicros: 1000, exact: true },
  },
};

let made = 0;
function rule(
  field: WorkflowField,
  operator: WorkflowRule['operator'],
  value: WorkflowRule['value'],
): WorkflowRule {
  made += 1;
  return { id: `rule-${String(made)}`, field: { kind: 'field', field }, operator, value };
}

const empty = { kind: 'state', state: 'empty' } as const;
const isVerified = rule('work_email', 'is', { kind: 'state', state: 'verified' });
const hasTitle = rule('job_title', 'is_not', empty);
const isGerman = rule('country', 'is', { kind: 'text', texts: ['Germany', 'Austria'] });

const isKnown: WorkflowRule = {
  ...{ id: 'rule-hubspot', field: { kind: 'hubspot' }, operator: 'is' },
  value: { kind: 'state', state: 'known' },
};
const isNotKnown: WorkflowRule = { ...isKnown, operator: 'is_not' };

function ifElse(rules: WorkflowRule[], join: IfElseStep['join'] = 'and'): IfElseStep {
  return { id, type: 'if_else', join, rules, yes: [], no: [] };
}

test.each([
  [{ type: 'lead_joins_list', sheetId }, 'Clinic owners', 'A lead joins Clinic owners'],
  [
    { type: 'value_found', output: 'work_email', sheetId: null, verifiedOnly: true },
    'Work email, any list',
    'A verified work email is found in any list',
  ],
  [
    { type: 'lookup_finds_nothing', output: 'phone_number', sheetId },
    'Phone, Clinic owners',
    'A phone lookup finds nothing in Clinic owners',
  ],
  [
    { type: 'schedule', sheetId, every: { unit: 'day' }, time: '06:00', leads: 'all' },
    'Every day at 06:00, Clinic owners',
    'Every day at 06:00',
  ],
  [
    {
      type: 'schedule',
      sheetId: null,
      every: { unit: 'week', weekday: 1 },
      time: '08:00',
      leads: 'all',
    },
    'Every Monday at 08:00',
    'Every Monday at 08:00',
  ],
  [
    {
      type: 'schedule',
      sheetId,
      every: { unit: 'month', day: 'last' },
      time: '08:00',
      leads: 'new',
    },
    'The last day of every month at 08:00, Clinic owners',
    'The last day of every month at 08:00',
  ],
  [{ type: 'by_hand', sheetId: null }, 'From any list', 'Started by hand'],
  [{ type: 'signal_happens', sheetId: null, signalId: null }, 'Any signal', 'Any signal comes in'],
  [
    { type: 'signal_happens', sheetId: null, signalId: id },
    'Pricing visits',
    'Pricing visits comes in',
  ],
  [
    { type: 'signal_happens', sheetId: null, signalId: sheetId },
    'A deleted signal',
    'A deleted signal comes in',
  ],
] satisfies [WorkflowStart, string, string][])(
  'describes the start %j',
  (start, note, startsWhen) => {
    expect(describeStart(start, names).note).toBe(note);
    expect(describeStartsWhen(start, names)).toBe(startsWhen);
  },
);

test.each([
  [
    { id, type: 'find', output: 'work_email', inputs: {}, skipWhenFilled: true },
    'Find work email',
    'Up to 0.9 credits a lead',
  ],
  [
    { id, type: 'find', output: 'company_domain', inputs: {}, skipWhenFilled: true },
    'Find company domain',
    '0.1 credits a lead',
  ],
  [
    { id, type: 'wait', until: { kind: 'duration', amount: 3, unit: 'days' } },
    'Wait',
    'For 3 days',
  ],
  [
    { id, type: 'wait', until: { kind: 'duration', amount: 1, unit: 'hours' } },
    'Wait',
    'For 1 hour',
  ],
  [
    { id, type: 'wait', until: { kind: 'date', date: '2027-01-04', time: '08:00' } },
    'Wait',
    'Until 4 January at 08:00',
  ],
  [
    { id, type: 'add_to_audience', audienceId, removeWhenLeft: false },
    'Add to ad audience',
    'Owners',
  ],
  [
    { id, type: 'call_webhook', url: 'https://hooks.example.com/a?token=secret' },
    'Call a webhook',
    'hooks.example.com',
  ],
  [{ id, type: 'change_list', action: 'take_out', sheetId }, 'Take out of list', 'Clinic owners'],
] satisfies [WorkflowStep, string, string][])('describes the step %j', (step, name, note) => {
  expect(describeStep(step, names)).toEqual({ name, note });
});

test('describes the rules of an If / else', () => {
  const describe = (step: IfElseStep) => describeStep(step, names).note;

  expect(describe(ifElse([]))).toBe('');
  expect(describe(ifElse([isVerified]))).toBe('Work email is verified');
  expect(describe(ifElse([isVerified, hasTitle]))).toBe('Verified email and a job title');
  expect(describe(ifElse([hasTitle, isGerman], 'or'))).toBe(
    'A job title or country is Germany or Austria',
  );
  expect(describe(ifElse([isKnown]))).toBe('Is in HubSpot already');
  expect(describe(ifElse([isNotKnown]))).toBe('Is not in HubSpot yet');
  expect(describe(ifElse([isVerified, isNotKnown]))).toBe('Verified email and not in HubSpot yet');
  expect(describe(ifElse([isVerified, hasTitle, isGerman]))).toBe(
    'Work email is verified, and 2 more rules',
  );
});

test.each([
  [[isVerified], { fields: { work_email: 'ada@example.com' }, isEmailVerified: true }, 'Verified'],
  [[isVerified], { fields: { work_email: 'ada@example.com' } }, 'Not verified'],
  [
    [isVerified, hasTitle],
    { fields: { work_email: 'a@b.co' }, isEmailVerified: true },
    'No job title',
  ],
  [[isGerman], { fields: { country: 'France' } }, 'Country is not Germany or Austria'],
  [[hasTitle], { fields: { job_title: 'CFO' } }, 'A job title'],
  [[isKnown], { fields: {}, isInHubspot: true }, 'In HubSpot already'],
  [[isKnown], { fields: {}, isInHubspot: false }, 'Not in HubSpot yet'],
  [[isNotKnown], { fields: {}, isInHubspot: true }, 'In HubSpot already'],
] satisfies [WorkflowRule[], Partial<LeadFacts>, string][])(
  'names the rule that decided',
  (rules, facts, reason) => {
    const step = ifElse(rules);
    const decision = decideBranch(step, {
      columns: {},
      isEmailVerified: false,
      ...facts,
    });

    expect(describeDecision(step, decision, names)).toBe(reason);
  },
);
