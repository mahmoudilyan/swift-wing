import type { SignInAccounts } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import {
  describeAccounts,
  describeLostAccount,
  describePowers,
  describeReplacing,
  findFirstUsable,
} from './describe-choice.ts';

const emea = { id: '508211946', name: 'Kestrel Robotics EMEA', currency: 'EUR', unusable: null };
const america = { id: '508377102', name: 'North America', currency: 'USD', unusable: null };
const closed = { id: '1', name: 'Old', currency: 'XQQ', unusable: 'closed' } as const;

function offer(change: Partial<SignInAccounts> = {}): SignInAccounts {
  return {
    platform: 'linkedin',
    personName: 'Ines Falk',
    replacesAccount: null,
    accounts: [closed, emea, america],
    ...change,
  };
}

test('an account shows its number, its currency and why it cannot be used', () => {
  expect(
    describeAccounts([emea, america, closed]).map(({ disabled, note }) => [note, disabled]),
  ).toEqual([
    ['508211946, billed in euros', false],
    ['508377102, billed in US dollars', false],
    ['1, billed in XQQ. Closed', true],
  ]);
  expect(describeAccounts([{ ...emea, currency: 'credits' }])[0]?.note).toBe(
    '508211946, billed in credits',
  );
  expect(findFirstUsable(offer().accounts)).toBe('508211946');
  expect(findFirstUsable([closed])).toBeNull();
});

test('only LinkedIn is unable to make ads', () => {
  expect(describePowers('linkedin').cannot).toBe("It can't make ads or spend your budget");
  expect(describePowers('meta').cannot).toBe('Swiftwing never makes ads or spends your budget');
});

test('another account means that the audiences are made again', () => {
  const replacesAccount = { id: emea.id, name: emea.name, audienceCount: 3 };
  const again = offer({ replacesAccount });

  expect(describeReplacing(again, emea.id)).toBeUndefined();
  expect(describeReplacing(again, america.id)).toBe(
    '3 audiences will be made again in this account. The old ones stay where they are.',
  );
  expect(describeLostAccount(again)).toBeUndefined();
  expect(describeLostAccount({ ...again, accounts: [america] })).toBe(
    "This person can't open Kestrel Robotics EMEA. Choose another account, or cancel and sign in as somebody who can.",
  );
});
