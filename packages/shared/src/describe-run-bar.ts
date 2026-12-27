import { formatCreditCount, toCredits } from './credits.ts';
import type { RunSummary, Usage } from './run-contract.ts';

export type RunBarState =
  | 'running'
  | 'starting'
  | 'resuming'
  | 'pausing'
  | 'ending'
  | 'out_of_credits'
  | 'at_limit'
  | 'our_side'
  | 'paused'
  | 'finished'
  | 'ended';

export type RunActionKind = 'pause' | 'resume' | 'end' | 'raise_limit' | 'buy_credits' | 'retry';

export type RunAction = {
  kind: RunActionKind;
  label: string;
  isDisabled: boolean;
  runIds: string[];
};

export type RunBarDescription = {
  state: RunBarState;
  title: string;
  icon: 'running' | 'retry' | 'pause' | 'cross' | 'check';
  track: 'normal' | 'soft' | 'full' | null;
  showsLeads: boolean;
  actions: RunAction[];
};

export type DescribedRun = Pick<
  RunSummary,
  'id' | 'status' | 'pauseReason' | 'doneCount' | 'failed' | 'limitMicros'
>;

type RunBarInput = {
  runs: readonly DescribedRun[];
  doneCount: number;
  usage: Usage;
  canBuyCredits: boolean;
};

const wholeNumber = new Intl.NumberFormat('en-US');

type RunState = Exclude<RunBarState, 'resuming'>;

const order: readonly RunState[] = [
  'running',
  'starting',
  'pausing',
  'ending',
  'out_of_credits',
  'at_limit',
  'our_side',
  'paused',
  'finished',
  'ended',
];

const looks = {
  running: { title: 'Running', icon: 'running', track: 'normal' },
  starting: { title: 'Starting', icon: 'running', track: 'normal' },
  resuming: { title: 'Resuming', icon: 'retry', track: 'soft' },
  pausing: { title: 'Pausing', icon: 'pause', track: 'soft' },
  ending: { title: 'Ending', icon: 'cross', track: 'soft' },
  out_of_credits: { title: 'Paused, no credits left this month', icon: 'pause', track: null },
  at_limit: { title: 'Paused at your credit limits', icon: 'pause', track: null },
  our_side: { title: 'Paused, a problem on our side', icon: 'pause', track: null },
  paused: { title: 'Paused', icon: 'pause', track: 'soft' },
  finished: { title: 'Finished', icon: 'check', track: 'full' },
  ended: { title: 'Ended', icon: 'cross', track: 'normal' },
} as const satisfies Record<RunBarState, Pick<RunBarDescription, 'title' | 'icon' | 'track'>>;

const pauseStates = {
  spending_limit: 'at_limit',
  workspace_allowance: 'out_of_credits',
  provider_price: 'our_side',
  provider_unavailable: 'our_side',
  service_unavailable: 'our_side',
} as const;

const statusStates = {
  starting: 'starting',
  running: 'running',
  stopping: 'pausing',
  stopped: 'paused',
  ending: 'ending',
  ended: 'ended',
  finished: 'finished',
} as const;

function readState({ status, pauseReason }: DescribedRun): RunState {
  return status === 'paused'
    ? pauseStates[pauseReason ?? 'service_unavailable']
    : statusStates[status];
}

function describeLimit(runs: readonly DescribedRun[]) {
  const [limit, ...others] = new Set(runs.map(({ limitMicros }) => limitMicros));
  return limit === undefined || limit === null || others.length > 0
    ? looks.at_limit.title
    : `Paused at your ${formatCreditCount(limit)} credit limit`;
}

function describeTitle(
  state: RunBarState,
  runs: readonly DescribedRun[],
  { doneCount, usage }: RunBarInput,
) {
  switch (state) {
    case 'resuming':
      return `Resuming at lead ${wholeNumber.format(doneCount + 1)}`;
    case 'at_limit':
      return describeLimit(runs);
    case 'out_of_credits':
      return (toCredits(usage).left ?? 0) >= 1
        ? 'Paused, too few credits left this month'
        : looks.out_of_credits.title;
    default:
      return looks[state].title;
  }
}

const labels = {
  pause: 'Pause run',
  resume: 'Resume run',
  end: 'End run',
  raise_limit: 'Raise limit',
  buy_credits: 'Get more credits',
} as const satisfies Partial<Record<RunActionKind, string>>;

const wholePauses: readonly RunState[] = ['out_of_credits', 'at_limit', 'our_side', 'paused'];

const actionsByState: Partial<
  Record<RunBarState, readonly (readonly [keyof typeof labels, readonly RunState[]])[]>
> = {
  running: [['pause', ['running']]],
  starting: [['pause', []]],
  resuming: [['pause', []]],
  pausing: [['resume', []]],
  paused: [['resume', ['paused']]],
  at_limit: [
    ['end', wholePauses],
    ['raise_limit', ['at_limit']],
  ],
  out_of_credits: [
    ['end', wholePauses],
    ['buy_credits', ['out_of_credits']],
  ],
  our_side: [['end', wholePauses]],
};

function listActions(
  state: RunBarState,
  byState: ReadonlyMap<RunState, readonly DescribedRun[]>,
  canBuyCredits: boolean,
): RunAction[] {
  return (actionsByState[state] ?? [])
    .filter(([kind]) => kind !== 'buy_credits' || canBuyCredits)
    .map(([kind, states]) => {
      const runIds = states.flatMap((wanted) => (byState.get(wanted) ?? []).map(({ id }) => id));
      return { kind, label: labels[kind], runIds, isDisabled: runIds.length === 0 };
    });
}

function listRetries(runs: readonly DescribedRun[]): RunAction[] {
  const failedRuns = runs.filter(({ status, failed }) => status === 'finished' && failed > 0);
  const failed = failedRuns.reduce((total, run) => total + run.failed, 0);
  return failed === 0
    ? []
    : [
        {
          kind: 'retry',
          label: `Retry ${wholeNumber.format(failed)} failed`,
          isDisabled: false,
          runIds: failedRuns.map(({ id }) => id),
        },
      ];
}

export function describeRunBar(input: RunBarInput): RunBarDescription | null {
  const { runs, canBuyCredits, doneCount } = input;
  const byState = Map.groupBy(runs, readState);
  const shown = order.find((state) => byState.has(state));
  if (shown === undefined) {
    return null;
  }
  const state = shown === 'starting' && doneCount > 0 ? 'resuming' : shown;
  const { icon, track } = looks[state];
  return {
    state,
    icon,
    track,
    title: describeTitle(state, byState.get(shown) ?? [], input),
    showsLeads: state !== 'our_side',
    actions: state === 'finished' ? listRetries(runs) : listActions(state, byState, canBuyCredits),
  };
}

const historyWords = {
  starting: 'Running',
  running: 'Running',
  stopping: 'Pausing',
  stopped: 'Paused',
  paused: 'Paused',
  ending: 'Ending',
  ended: 'Ended',
  finished: 'Finished',
} as const;

export function describeRunStatus(status: RunSummary['status']) {
  return historyWords[status];
}
