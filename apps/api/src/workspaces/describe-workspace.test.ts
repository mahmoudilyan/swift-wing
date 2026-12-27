import { expect, test } from 'vitest';
import { describeWorkspace } from './describe-workspace.ts';

const stored = { name: 'Kestrel Robotics', hasActiveRun: true, reservedMicros: 900_000 };
const at = new Date('2026-12-31T23:59:59Z');

test('counts credits without promising the reserved ones back', () => {
  expect(
    describeWorkspace('id', { ...stored, spentMicros: 5_653_000, allowanceMicros: 10_000_000 }, at),
  ).toEqual({
    id: 'id',
    name: 'Kestrel Robotics',
    plan: null,
    credits: { monthly: 10_000, total: 10_000, left: 4347, used: 5653, renewsOn: '2027-01-01' },
    hasActiveRun: true,
    canBuyCredits: false,
    accountProblem: null,
  });
});

test('has no total and nothing left to count without a monthly limit', () => {
  const { credits } = describeWorkspace(
    'id',
    { ...stored, spentMicros: 1, allowanceMicros: null },
    new Date('2027-01-31T12:00:00Z'),
  );

  expect(credits).toEqual({
    monthly: null,
    total: null,
    left: null,
    used: 1,
    renewsOn: '2027-02-01',
  });
});
