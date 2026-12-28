import type { WorkflowState } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { describeLastRun, describePhoneState, isMoving } from './describe-last-run.ts';

const clock = { now: new Date('2026-12-27T11:00:00Z'), timeZone: 'UTC' };
const nothing = { reason: null, failedStepId: null, leadCount: 0, onTheirWay: 0, at: null };
const at = '2026-12-27T10:56:00Z';

test.each<[Partial<WorkflowState> & Pick<WorkflowState, 'kind'>, string, string]>([
  [
    { kind: 'failed', reason: 'Slack signed out', leadCount: 3 },
    'failed',
    'Failed, Slack signed out',
  ],
  [{ kind: 'list_deleted' }, 'failed', 'Failed, the list was deleted'],
  [{ kind: 'no_credits', leadCount: 4 }, 'paused', 'Paused, no credits left'],
  [{ kind: 'running', leadCount: 1200 }, 'running', 'Running, 1,200 leads on their way'],
  [{ kind: 'running', leadCount: 1 }, 'running', 'Running, 1 lead on its way'],
  [{ kind: 'waiting', leadCount: 2 }, 'queued', 'Waiting, 2 leads'],
  [{ kind: 'finished', at }, 'done', 'Finished, 4 minutes ago'],
  [{ kind: 'not_run' }, 'none', 'Not run'],
])('describes the last run of %o', (state, status, words) => {
  expect(describeLastRun({ ...nothing, ...state }, clock)).toEqual({ status, words });
});

test('a workflow keeps moving while leads are on their way, also when others stopped', () => {
  expect(isMoving({ onTheirWay: 8 })).toBe(true);
  expect(isMoving({ onTheirWay: 0 })).toBe(false);
});

test('a workflow that is off says so on a phone, unless it failed', () => {
  const finished: WorkflowState = { ...nothing, kind: 'finished', at };
  const failed: WorkflowState = { ...nothing, kind: 'failed', reason: 'no email' };
  expect(describePhoneState({ enabled: false, state: finished }, clock).words).toBe('Off');
  expect(describePhoneState({ enabled: false, state: failed }, clock).words).toBe(
    'Failed, no email',
  );
  expect(describePhoneState({ enabled: true, state: finished }, clock).status).toBe('done');
});
