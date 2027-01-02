import type { SignInAccounts } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import {
  describeAccounts,
  describeLostAccount,
  describePowers,
  describeReplacing,
  findFirstChoice,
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
});

test('the account of before is chosen first, or else the first one that can be used', () => {
  const counts = { audienceCount: 0, stayingCount: 0, leavingCount: 0 };
  const findFirst = (id: string, accounts = offer().accounts) =>
    findFirstChoice(offer({ accounts, replacesAccount: { id, name: 'Old', ...counts } }));

  expect(findFirstChoice(offer())).toBe(emea.id);
  expect(findFirst(america.id)).toBe(america.id);
  expect(findFirst(closed.id)).toBe(emea.id);
  expect(findFirst('gone')).toBe(emea.id);
  expect(findFirst(closed.id, [closed])).toBeNull();
});

test('only LinkedIn is unable to make ads', () => {
  expect(describePowers('linkedin').cannot).toBe("It can't make ads or spend your budget");
  expect(describePowers('meta').cannot).toBe('Swiftwing never makes ads or spends your budget');
});

test.each([
  [
    { audienceCount: 2, stayingCount: 2, leavingCount: 0 },
    "2 audiences will be made again in this account. The old ones stay in Kestrel Robotics EMEA, and Swiftwing can't take anybody out of them any more. Delete them in LinkedIn Campaign Manager.",
  ],
  [
    { audienceCount: 2, stayingCount: 2, leavingCount: 1200 },
    "2 audiences will be made again in this account. The old ones stay in Kestrel Robotics EMEA, and Swiftwing can't take anybody out of them any more. Delete them in LinkedIn Campaign Manager. 1,200 people in them may no longer be there, so do this soon.",
  ],
  [
    { audienceCount: 1, stayingCount: 1, leavingCount: 1 },
    "1 audience will be made again in this account. The old one stays in Kestrel Robotics EMEA, and Swiftwing can't take anybody out of it any more. Delete it in LinkedIn Campaign Manager. 1 person in it may no longer be there, so do this soon.",
  ],
  [
    { audienceCount: 2, stayingCount: 3, leavingCount: 3 },
    "2 audiences will be made again in this account. 3 audiences stay in Kestrel Robotics EMEA, and Swiftwing can't take anybody out of them any more. Delete them in LinkedIn Campaign Manager. 3 people in them may no longer be there, so do this soon.",
  ],
  [
    { audienceCount: 2, stayingCount: 1, leavingCount: 0 },
    "2 audiences will be made again in this account. 1 audience stays in Kestrel Robotics EMEA, and Swiftwing can't take anybody out of it any more. Delete it in LinkedIn Campaign Manager.",
  ],
  [
    { audienceCount: 0, stayingCount: 1, leavingCount: 3 },
    "1 audience stays in Kestrel Robotics EMEA, and Swiftwing can't take anybody out of it any more. Delete it in LinkedIn Campaign Manager. 3 people in it may no longer be there, so do this soon.",
  ],
  [
    { audienceCount: 1, stayingCount: 0, leavingCount: 0 },
    '1 audience will be made again in this account.',
  ],
  [{ audienceCount: 0, stayingCount: 0, leavingCount: 0 }, undefined],
])('another account says what happens to the old audiences: %o', (counts, words) => {
  const again = offer({ replacesAccount: { id: emea.id, name: emea.name, ...counts } });

  expect(describeReplacing(again, america.id)).toBe(words);
  expect(describeReplacing(again, emea.id)).toBeUndefined();
  expect(describeReplacing(again, null)).toBeUndefined();
});

test('the old audiences are deleted in the tool of their own platform', () => {
  const counts = { audienceCount: 1, stayingCount: 1, leavingCount: 0 };
  const replacesAccount = { id: '1', name: 'Old', ...counts };
  const describe = (platform: SignInAccounts['platform']) =>
    describeReplacing(offer({ platform, replacesAccount }), emea.id);

  expect(describe('meta')).toMatch(/ Delete it in Meta Ads Manager\.$/);
  expect(describe('google_ads')).toMatch(/ Delete it in Google Ads\.$/);
  expect(describeReplacing(offer(), emea.id)).toBeUndefined();
});

test('somebody who cannot open the old account is told so', () => {
  const counts = { audienceCount: 3, stayingCount: 3, leavingCount: 0 };
  const replacesAccount = { id: emea.id, name: emea.name, ...counts };
  const again = offer({ replacesAccount });

  expect(describeLostAccount(again)).toBeUndefined();
  expect(describeLostAccount({ ...again, accounts: [america] })).toBe(
    "This person can't open Kestrel Robotics EMEA. Choose another account, or cancel and sign in as somebody who can.",
  );
});
