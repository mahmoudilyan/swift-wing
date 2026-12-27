import type { WorkflowState, WorkflowSummary } from '@swift-wing/shared';
import type { BadgeStatus } from '@swift-wing/ui';
import { formatCount } from '../format-count.ts';
import { formatWhen } from './format-when.ts';
import type { Clock } from './format-when.ts';

export type RunWords = { status: BadgeStatus; words: string };

export function describeOnTheirWay(count: number) {
  return `${formatCount(count, 'lead')} on ${count === 1 ? 'its' : 'their'} way`;
}

type Describe = (state: WorkflowState, clock: Clock) => RunWords;

const describers: Record<WorkflowState['kind'], Describe> = {
  failed: ({ reason }) => ({ status: 'failed', words: `Failed, ${reason ?? 'leads stopped'}` }),
  list_deleted: () => ({ status: 'failed', words: 'Failed, the list was deleted' }),
  no_credits: () => ({ status: 'paused', words: 'Paused, no credits left' }),
  our_problem: () => ({ status: 'paused', words: 'Paused, a problem on our side' }),
  running: ({ leadCount }) => ({
    status: 'running',
    words: `Running, ${describeOnTheirWay(leadCount)}`,
  }),
  waiting: ({ leadCount }) => ({
    status: 'queued',
    words: `Waiting, ${formatCount(leadCount, 'lead')}`,
  }),
  finished: ({ at }, clock) => ({
    status: 'done',
    words: at === null ? 'Finished' : `Finished, ${formatWhen(at, clock)}`,
  }),
  not_run: () => ({ status: 'none', words: 'Not run' }),
};

export function describeLastRun(state: WorkflowState, clock: Clock) {
  return describers[state.kind](state, clock);
}

export function describePhoneState(
  { enabled, state }: Pick<WorkflowSummary, 'enabled' | 'state'>,
  clock: Clock,
): RunWords {
  const lastRun = describeLastRun(state, clock);
  return enabled || lastRun.status === 'failed' ? lastRun : { status: 'none', words: 'Off' };
}

export function isMoving({ kind }: Pick<WorkflowState, 'kind'>) {
  return ['running', 'waiting', 'no_credits', 'our_problem'].includes(kind);
}
