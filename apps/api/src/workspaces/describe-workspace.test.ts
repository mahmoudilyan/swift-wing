import { expect, test } from 'vitest';
import { describeWorkspace } from './describe-workspace.ts';

const stored = {
  accountProblem: 'Slack has signed out',
  name: 'Kestrel Robotics',
  hasActiveRun: true,
  reservedMicros: 900_000,
  freeMicros: null,
  boughtMicros: 0,
  searchSpentMicros: 0,
  companySpentMicros: 0,
  signalSpentMicros: 0,
};
const billing = {
  planName: 'Growth',
  nextMicros: 40_000_000,
  buyingBlock: null,
};
const at = new Date('2026-12-31T23:59:59Z');

test('counts credits without promising the reserved ones back', () => {
  expect(
    describeWorkspace(
      'id',
      {
        ...stored,
        spentMicros: 5_653_000,
        monthlyMicros: 10_000_000,
        allowanceMicros: 10_000_000,
      },
      billing,
      at,
    ),
  ).toEqual({
    id: 'id',
    name: 'Kestrel Robotics',
    plan: { name: 'Growth' },
    credits: {
      monthly: 10_000,
      total: 10_000,
      left: 4347,
      used: 5653,
      next: 40_000,
      renewsOn: '2027-01-01',
    },
    hasActiveRun: true,
    canBuyCredits: true,
    buyingBlock: null,
    accountProblem: 'Slack has signed out',
  });
});

test('keeps the credits of the month apart from bought ones', () => {
  const { credits } = describeWorkspace(
    'id',
    {
      ...stored,
      spentMicros: 11_000_000,
      monthlyMicros: 10_000_000,
      boughtMicros: 5_000_000,
      allowanceMicros: 15_000_000,
    },
    billing,
    at,
  );

  expect(credits).toMatchObject({ monthly: 10_000, total: 15_000, left: 4000, used: 11_000 });
});

test('has no total and nothing left to count without a monthly limit', () => {
  const { credits } = describeWorkspace(
    'id',
    { ...stored, spentMicros: 1, monthlyMicros: null, allowanceMicros: null },
    { planName: null, nextMicros: null, buyingBlock: 'no_limit' },
    new Date('2027-01-31T12:00:00Z'),
  );

  expect(credits).toEqual({
    monthly: null,
    total: null,
    left: null,
    used: 1,
    next: null,
    renewsOn: '2027-02-01',
  });
});
