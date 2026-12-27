import { expect, test } from 'vitest';
import { describeRunBar, describeRunStatus } from './describe-run-bar.ts';
import type { DescribedRun, RunBarDescription } from './describe-run-bar.ts';

const usage = { spentMicros: 5_653_000, allowanceMicros: 10_000_000 };
const usedUp = { spentMicros: 10_000_000, allowanceMicros: 10_000_000 };

function run(changes: Partial<DescribedRun> = {}): DescribedRun {
  return {
    id: 'email',
    status: 'running',
    pauseReason: null,
    doneCount: 13,
    failed: 0,
    limitMicros: 500_000,
    ...changes,
  };
}

function describe(
  runs: readonly DescribedRun[],
  { doneCount = 13, canBuyCredits = true, isUsedUp = false } = {},
) {
  return describeRunBar({ runs, doneCount, canBuyCredits, usage: isUsedUp ? usedUp : usage });
}

const summarize = (bar: RunBarDescription | null) => ({
  title: bar?.title,
  icon: bar?.icon,
  track: bar?.track,
  leads: bar?.showsLeads,
  buttons: bar?.actions.map(({ label, isDisabled }) => (isDisabled ? `(${label})` : label)),
});

const limitPause = { status: 'paused', pauseReason: 'spending_limit' } as const;
const creditPause = { status: 'paused', pauseReason: 'workspace_allowance' } as const;

test.each([
  ['starting', { status: 'starting' }, 0, 'Starting', 'running', 'normal', ['(Pause run)']],
  ['resuming', { status: 'starting' }, 13, 'Resuming at lead 14', 'retry', 'soft', ['(Pause run)']],
  ['running', { status: 'running' }, 13, 'Running', 'running', 'normal', ['Pause run']],
  ['stopping', { status: 'stopping' }, 13, 'Pausing', 'pause', 'soft', ['(Resume run)']],
  ['stopped', { status: 'stopped' }, 13, 'Paused', 'pause', 'soft', ['Resume run']],
  [
    'at its limit',
    { ...limitPause, limitMicros: 200_000 },
    13,
    'Paused at your 200 credit limit',
    'pause',
    null,
    ['End run', 'Raise limit'],
  ],
  ['ending', { status: 'ending' }, 13, 'Ending', 'cross', 'soft', []],
  ['ended', { status: 'ended' }, 13, 'Ended', 'cross', 'normal', []],
  ['finished', { status: 'finished' }, 120, 'Finished', 'check', 'full', []],
  [
    'finished with failures',
    { status: 'finished', failed: 15 },
    120,
    'Finished',
    'check',
    'full',
    ['Retry 15 failed'],
  ],
] as const)(
  'describes a run that is %s',
  (_name, changes, doneCount, title, icon, track, buttons) => {
    expect(summarize(describe([run(changes)], { doneCount }))).toEqual({
      title,
      icon,
      track,
      buttons,
      leads: true,
    });
  },
);

test.each(['service_unavailable', 'provider_unavailable', 'provider_price'] as const)(
  'a pause for %s is a problem on our side',
  (pauseReason) => {
    expect(summarize(describe([run({ status: 'paused', pauseReason })]))).toEqual({
      title: 'Paused, a problem on our side',
      icon: 'pause',
      track: null,
      leads: false,
      buttons: ['End run'],
    });
  },
);

test('without credits it offers more of them, where they can be bought', () => {
  expect(summarize(describe([run(creditPause)], { isUsedUp: true }))).toEqual({
    title: 'Paused, no credits left this month',
    icon: 'pause',
    track: null,
    leads: true,
    buttons: ['End run', 'Get more credits'],
  });
  expect(describe([run(creditPause)])?.title).toBe('Paused, too few credits left this month');
  expect(
    summarize(describe([run(creditPause)], { isUsedUp: true, canBuyCredits: false })).buttons,
  ).toEqual(['End run']);
});

test('several runs show the first state that applies, and buttons act on the fitting runs', () => {
  const running = run({ id: 'phone' });
  const stopped = run({ id: 'title', status: 'stopped' });
  const finished = run({ id: 'domain', status: 'finished', failed: 2 });

  expect(describe([stopped, finished, running, run(limitPause)])).toMatchObject({
    state: 'running',
    actions: [{ kind: 'pause', runIds: ['phone'] }],
  });
  expect(
    describe([stopped, finished, run(limitPause), run({ ...creditPause, id: 'x' })]),
  ).toMatchObject({
    state: 'out_of_credits',
    actions: [
      { kind: 'end', runIds: ['x', 'email', 'title'] },
      { kind: 'buy_credits', runIds: ['x'] },
    ],
  });
  expect(describe([finished, stopped])?.state).toBe('paused');
  expect(describe([run({ status: 'ended' }), finished])).toMatchObject({
    state: 'finished',
    actions: [{ label: 'Retry 2 failed', runIds: ['domain'] }],
  });
});

test('two different limits are not named', () => {
  const runs = [run(limitPause), run({ ...limitPause, id: 'phone', limitMicros: 200_000 })];

  expect(describe(runs)?.title).toBe('Paused at your credit limits');
  expect(describe(runs.map((paused) => ({ ...paused, limitMicros: 1_200_000 })))?.title).toBe(
    'Paused at your 1,200 credit limit',
  );
});

test('there is no bar without a run', () => {
  expect(describe([])).toBeNull();
});

test('the history uses one word for each status', () => {
  expect(
    (
      [
        'starting',
        'running',
        'stopping',
        'stopped',
        'paused',
        'ending',
        'ended',
        'finished',
      ] as const
    ).map(describeRunStatus),
  ).toEqual(['Running', 'Running', 'Pausing', 'Paused', 'Paused', 'Ending', 'Ended', 'Finished']);
});
