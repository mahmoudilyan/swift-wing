import { randomUUID } from 'node:crypto';
import type { IfElseStep, LeafStep, WorkflowDefinition, WorkflowStep } from '@swift-wing/shared';

type StepOf<Type extends LeafStep['type']> = Extract<LeafStep, { type: Type }>;
type Field = 'name' | 'company' | 'work_email' | 'country' | 'first_name' | 'last_name';

function takeFrom(field: Field) {
  return { kind: 'field', field } as const;
}

export const make = {
  webhook: (url: string): StepOf<'call_webhook'> => ({
    id: randomUUID(),
    type: 'call_webhook',
    url,
  }),
  wait: (days: number): StepOf<'wait'> => ({
    id: randomUUID(),
    type: 'wait',
    until: { kind: 'duration', amount: days, unit: 'days' },
  }),
  slack: (each: 'lead' | 'group', message: string): StepOf<'post_to_slack'> => ({
    id: randomUUID(),
    type: 'post_to_slack',
    channel: { id: 'C0SALES', name: 'sales' },
    each,
    message,
  }),
  hubspot: (country: string | null = null): StepOf<'send_to_hubspot'> => ({
    id: randomUUID(),
    type: 'send_to_hubspot',
    mapping: [
      { property: 'email', label: 'Email', source: takeFrom('work_email'), fixed: null },
      { property: 'firstname', label: 'First name', source: takeFrom('first_name'), fixed: null },
      { property: 'lastname', label: 'Last name', source: takeFrom('last_name'), fixed: null },
      { property: 'country', label: 'country', source: takeFrom('country'), fixed: country },
    ],
  }),
  find: (skipWhenFilled = true): StepOf<'find'> => ({
    id: randomUUID(),
    type: 'find',
    output: 'work_email',
    inputs: { name: takeFrom('name'), company: takeFrom('company') },
    skipWhenFilled,
  }),
  changeList: (action: 'add' | 'take_out', sheetId: string): StepOf<'change_list'> => ({
    id: randomUUID(),
    type: 'change_list',
    action,
    sheetId,
  }),
  audience: (audienceId: string): StepOf<'add_to_audience'> => ({
    id: randomUUID(),
    type: 'add_to_audience',
    audienceId,
    removeWhenLeft: true,
  }),
  ifInHubspot: (yes: WorkflowStep[], no: WorkflowStep[] = []): IfElseStep => ({
    id: randomUUID(),
    type: 'if_else',
    join: 'and',
    rules: [
      {
        id: randomUUID(),
        field: { kind: 'hubspot' },
        operator: 'is',
        value: { kind: 'state', state: 'known' },
      },
    ],
    yes,
    no,
  }),
  ifEmailVerified: (yes: WorkflowStep[], no: WorkflowStep[] = []): IfElseStep => ({
    id: randomUUID(),
    type: 'if_else',
    join: 'and',
    rules: [
      {
        id: randomUUID(),
        field: takeFrom('work_email'),
        operator: 'is',
        value: { kind: 'state', state: 'verified' },
      },
    ],
    yes,
    no,
  }),
};

export function define(sheetId: string | null, steps: WorkflowStep[]): WorkflowDefinition {
  return { schema: 1, timeZone: 'UTC', start: { type: 'lead_joins_list', sheetId }, steps };
}
