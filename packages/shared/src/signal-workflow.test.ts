import { randomUUID } from 'node:crypto';
import { expect, test } from 'vitest';
import { findWorkflowProblems } from './find-workflow-problems.ts';
import { createSignalDefinition, readStepAction } from './signal-workflow.ts';
import type { SignalAction } from './tracked-signal.ts';
import type { WorkflowContext } from './workflow-context.ts';
import { workflowDefinitionSchema } from './workflow-definition.ts';
import type { WorkflowStep } from './workflow-definition.ts';

const signalId = randomUUID();
const audienceId = randomUUID();
const actions: SignalAction[] = [
  { type: 'find_email' },
  { type: 'find_phone' },
  { type: 'send_to_hubspot' },
  { type: 'post_to_slack', channel: { id: 'C1', name: 'sales' } },
  { type: 'call_webhook', url: 'https://hooks.example.com/in' },
  { type: 'add_to_audience', audienceId },
  { type: 'start_workflow', workflowId: randomUUID() },
];
const context: WorkflowContext = {
  now: new Date('2026-12-28T00:00:00Z'),
  isSample: false,
  lists: [],
  audiences: [{ id: audienceId, name: 'Visitors', platforms: [] }],
  signals: [{ id: signalId, name: 'Pricing' }],
  accounts: {
    hubspot: { state: 'connected', readsCompanies: true },
    slack: { state: 'connected' },
  },
  webhooks: { setUp: true, allowsPrivate: false },
};
const create = (chosen: readonly SignalAction[], previousSteps: readonly WorkflowStep[] = []) =>
  createSignalDefinition({ signalId, actions: chosen, previousSteps, makeId: randomUUID });

test('makes a workflow that can run from every action', () => {
  const definition = create(actions);
  expect(workflowDefinitionSchema.parse(definition)).toEqual(definition);
  expect(findWorkflowProblems(definition, context)).toEqual([]);
  expect(definition.start).toEqual({ type: 'signal_happens', sheetId: null, signalId });
  expect(definition.steps.map(readStepAction)).toEqual(
    actions.slice(0, -1).map(({ type }) => type),
  );
});

test('a step keeps its ID while its action stays', () => {
  const before = create(actions);
  const after = create(
    [{ type: 'post_to_slack', channel: { id: 'C2', name: 'hot' } }, { type: 'find_email' }],
    before.steps,
  );
  expect(after.steps.map(({ id }) => id)).toEqual([before.steps[3]?.id, before.steps[0]?.id]);
  expect(after.steps[0]).toMatchObject({ channel: { id: 'C2' } });
});

test('knows only the steps a signal can take', () => {
  const find = { id: signalId, inputs: {}, skipWhenFilled: true };
  expect(readStepAction({ ...find, type: 'find', output: 'job_title' })).toBeNull();
  expect(
    readStepAction({ id: signalId, type: 'change_list', action: 'add', sheetId: null }),
  ).toBeNull();
});
