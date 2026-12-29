import { describeStep } from '@swift-wing/shared';
import type { WorkflowStep, WorkflowTest } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { describeTestLines, describeTestNote, summariseTest } from './describe-test.ts';
import type { TestedStep } from './describe-test.ts';
import { define, find, ifElse, wait } from './example-steps.ts';

const names = {
  lists: [{ id: 'list', name: 'Clinics' }],
  audiences: [{ id: 'people', name: 'Verified contacts' }],
};
const audience: WorkflowStep = {
  id: 'audience',
  type: 'add_to_audience',
  audienceId: 'people',
  removeWhenLeft: false,
};
const hubspot: WorkflowStep = { id: 'hubspot', type: 'send_to_hubspot', mapping: [] };
const webhook: WorkflowStep = { id: 'hook', type: 'call_webhook', url: 'https://a.example/x' };
const list: WorkflowStep = { id: 'move', type: 'change_list', action: 'add', sheetId: 'list' };
const definition = define([
  find('email', 'work_email'),
  wait('pause'),
  webhook,
  list,
  ifElse('fork', { yes: [audience, hubspot] }),
]);

function tested(stepId: string, rest: Partial<TestedStep> & Pick<TestedStep, 'outcome'>) {
  return { stepId, value: null, branch: null, decidedByRuleId: null, creditMicros: 0, ...rest };
}

const result: WorkflowTest = {
  id: 'test',
  status: 'finished',
  lead: { name: 'Helen Strand', company: 'Brookfield Physio' },
  milliseconds: 3400,
  creditMicros: 9000,
  steps: [
    tested('email', { outcome: 'found_verified', value: 'h@example.com', creditMicros: 9000 }),
    tested('pause', { outcome: 'not_waited' }),
    tested('hook', { outcome: 'not_sent' }),
    tested('move', { outcome: 'already_there' }),
    tested('fork', { outcome: 'decided', branch: 'yes', decidedByRuleId: 'fork-rule' }),
    tested('audience', { outcome: 'would_join' }),
    tested('hubspot', { outcome: 'needs_email' }),
  ],
};

test('tells what a lead did at every step', () => {
  expect(
    describeTestLines(definition, result, names).map(({ icon, words }) => [icon, words]),
  ).toEqual([
    ['check', 'Found h@example.com'],
    ['dash', 'Would wait 3 days'],
    ['dash', 'Would call a.example'],
    ['dash', 'Already in Clinics'],
    ['check', 'A job title, so it took Yes'],
    ['dash', 'Would join Verified contacts'],
    ['failed', 'Would fail, HubSpot needs an email'],
  ]);
});

test('leaves out a step that was removed after the test', () => {
  expect(describeTestLines(define([wait('pause')]), result, names)).toHaveLength(1);
});

test('puts the outcome on the step', () => {
  const fork = tested('fork', { outcome: 'decided', branch: 'no', decidedByRuleId: 'fork-rule' });
  expect(describeTestNote(ifElse('fork'), fork, names)).toBe('No job title, so No');
  expect(describeTestNote(hubspot, tested('hubspot', { outcome: 'not_sent' }), names)).toBe(
    'Not sent in a test',
  );
  expect(describeTestNote(list, tested('move', { outcome: 'would_join' }), names)).toBe(
    'Not changed in a test',
  );
  expect(describeStep(hubspot, names).note).toBe('Create or update a contact');
});

test('sums a test up', () => {
  expect(summariseTest(definition, { ...result, steps: result.steps.slice(0, -1) }, names)).toEqual(
    {
      status: 'finished',
      title: 'Test finished',
      text: 'Helen Strand took Yes',
    },
  );
  const running = { ...result, status: 'running', steps: result.steps.slice(0, 2) } as const;
  expect(summariseTest(definition, running, names)).toMatchObject({
    title: 'Testing with Helen Strand',
    text: 'Step 3',
  });
  const stopped = { ...result, status: 'failed', steps: result.steps.slice(0, 1) } as const;
  expect(summariseTest(definition, stopped, names).title).toBe('Test stopped at Find work email');
  const plain = { ...result, lead: { name: '', company: 'Kestrel' }, steps: [] };
  expect(summariseTest(definition, plain, names).text).toBe('Kestrel went through');
});

test('says where a lead would stop, although the test itself finished', () => {
  expect(summariseTest(definition, result, names)).toEqual({
    status: 'failed',
    title: 'Test finished',
    text: 'Helen Strand took Yes, then would stop at Send to HubSpot',
  });
  const waiting = [tested('fork', { outcome: 'hubspot_not_ready' })];
  expect(summariseTest(definition, { ...result, steps: waiting }, names)).toMatchObject({
    status: 'failed',
    text: 'Helen Strand would stop at If / else',
  });
  expect(describeTestLines(definition, { steps: waiting }, names)).toMatchObject([
    {
      icon: 'failed',
      words: "Would stop, HubSpot can't be asked. Connect it or sign in again",
    },
  ]);
  const steps = [tested('hubspot', { outcome: 'needs_email' })];
  expect(summariseTest(definition, { ...result, steps }, names).text).toBe(
    'Helen Strand would stop at Send to HubSpot',
  );
});
