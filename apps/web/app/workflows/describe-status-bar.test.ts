import type { WorkflowDetail, WorkflowState } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { describeMonth, describeStatusBar } from './describe-status-bar.ts';
import { define, find, wait } from './example-steps.ts';

const clock = { now: new Date('2026-12-27T11:00:00Z'), timeZone: 'UTC' };
const names = { lists: [{ id: 'list', name: 'Clinic owners' }] };
const nothing = { reason: null, failedStepId: null, leadCount: 0, onTheirWay: 0, at: null };
const statistics = {
  started: 120,
  finished: 90,
  creditMicros: 897_000,
  lastFinishedAt: '2026-12-27T10:56:00Z',
  nextWakeAt: null,
  steps: {},
};

type State = Partial<WorkflowState> & Pick<WorkflowState, 'kind'>;
type Change = Partial<Omit<WorkflowDetail, 'state'>>;

function describe(state: State, change: Change = {}) {
  const definition = define([find('email', 'work_email'), wait('pause')]);
  const workflow = {
    definition,
    enabled: true,
    statistics,
    ...change,
    state: { ...nothing, ...state },
  };
  const { text, title } = describeStatusBar({ workflow, names, clock });
  return [title, text];
}

const failedAt = (steps: Record<string, number>) => ({
  statistics: {
    ...statistics,
    steps: Object.fromEntries(
      Object.entries(steps).map(([id, failed]) => [id, { reached: 96, yes: 0, no: 0, failed }]),
    ),
  },
});

test('says at which step leads stopped, or at how many', () => {
  expect(describe({ kind: 'failed', leadCount: 6 }, failedAt({ email: 6 }))).toEqual([
    '6 leads stopped at Find work email',
    'The other 90 went through',
  ]);
  expect(describe({ kind: 'failed', leadCount: 7 }, failedAt({ email: 6, pause: 1 }))).toEqual([
    '7 leads stopped at 2 steps',
    'The other 90 went through',
  ]);
  expect(describe({ kind: 'failed', leadCount: 6, onTheirWay: 8 }, failedAt({ email: 6 }))[1]).toBe(
    '8 leads on their way',
  );
});

test.each<[State, string, string]>([
  [{ kind: 'list_deleted' }, 'The list was deleted', 'Choose another list to start from'],
  [{ kind: 'no_credits', leadCount: 3 }, 'Paused, no credits left this month', '3 leads wait'],
  [{ kind: 'our_problem' }, 'Paused, a problem on our side', 'Resumes by itself'],
  [{ kind: 'running', leadCount: 12 }, 'Running', '12 leads on their way'],
  [
    { kind: 'waiting', leadCount: 1, at: '2026-12-27T14:30:00Z' },
    '1 lead is waiting',
    'The next one goes on at 14:30 today',
  ],
  [{ kind: 'finished' }, 'All leads through', 'The last one 4 minutes ago'],
])('describes %o', (state, title, text) => {
  expect(describe(state)).toEqual([title, text]);
});

test('says when a workflow without leads starts', () => {
  const starting = (start: WorkflowDetail['definition']['start']) =>
    describe({ kind: 'not_run' }, { definition: { ...define([]), start } })[1];

  expect(starting({ type: 'lead_joins_list', sheetId: 'list' })).toBe(
    'It starts when a lead joins Clinic owners',
  );
  const daily = {
    type: 'schedule',
    sheetId: 'list',
    every: { unit: 'day' },
    time: '06:00',
    leads: 'all',
  } as const;
  expect(starting(daily)).toBe('It starts every day at 06:00');
  expect(starting({ ...daily, every: { unit: 'month', day: 1 } })).toBe(
    'It starts on day 1 of every month at 06:00',
  );
  expect(starting({ type: 'by_hand', sheetId: null })).toBe(
    'It starts when you send leads through it',
  );
  expect(starting({ type: 'signal_happens', sheetId: null, signalId: null })).toBe(
    'It starts when any signal comes in',
  );
});

test('a workflow that is off says so, and still says what is on its way', () => {
  expect(describe({ kind: 'finished' }, { enabled: false })[0]).toBe('Off');
  expect(describe({ kind: 'running', leadCount: 1 }, { enabled: false })).toEqual([
    'Running',
    '1 lead on its way',
  ]);
});

test('sums the month up', () => {
  expect(describeMonth(statistics)).toBe('120 leads and 89.7 credits this month');
});
