import type { PlatformConnection } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { findAccountNotice } from './describe-accounts.ts';

const moments = { now: new Date('2026-12-26T12:00:00Z'), timeZone: 'Europe/Berlin' };

function connectTo(accountName = 'Kestrel Robotics', change = {}) {
  return {
    id: '0193b4c0-0000-7000-8000-000000000001',
    accountName,
    signedOutAt: null,
    signInEndsAt: null,
    ...change,
  };
}

function account(change: Partial<PlatformConnection> = {}, name = 'Kestrel Robotics') {
  const connection = connectTo(name);
  return {
    platform: 'meta',
    state: 'connected',
    connection,
    needsSignIn: false,
    meetingsOf: null,
    audienceCount: 0,
    workflowCount: 0,
    stoppedAt: null,
    ...change,
  } satisfies PlatformConnection;
}

function signedOut(change: Partial<PlatformConnection>) {
  const signedOutAt = '2026-12-24T09:00:00Z';
  return account({
    state: 'signed_out',
    connection: connectTo('Kestrel Robotics', { signedOutAt }),
    stoppedAt: signedOutAt,
    ...change,
  });
}

function endingAt(signInEndsAt: string, audienceCount = 0) {
  return account({
    platform: 'linkedin',
    connection: connectTo('Kestrel Robotics EMEA', { signInEndsAt }),
    audienceCount,
  });
}

test('one notice says that a platform signed out, and since when', () => {
  expect(findAccountNotice(signedOut({ audienceCount: 2 }), moments)).toEqual({
    platform: 'meta',
    tone: 'failed',
    title: 'Meta signed you out',
    text: '2 audiences stopped updating on 24 December.',
    action: 'Sign in to Meta again',
  });
  expect(findAccountNotice(signedOut({ audienceCount: 2 }), moments, [])?.text).toBe(
    'It stopped updating on 24 December.',
  );
  expect(findAccountNotice(signedOut({}), moments)?.text).toBeUndefined();
});

test('the page of an audience says how many people still have to leave, and how to stop the ads', () => {
  const leaving = [
    { platform: 'linkedin' as const, leavingCount: 9 },
    { platform: 'meta' as const, leavingCount: 3 },
  ];
  const people =
    '3 people still have to be taken out at Meta. Sign in again, and we take them out first. Until then, pause the ads that use this audience in Meta Ads Manager.';
  const read = (change: Partial<PlatformConnection>) =>
    findAccountNotice({ ...signedOut({}), ...change }, moments, leaving)?.text;
  expect(read({ audienceCount: 2 })).toBe(`It stopped updating on 24 December. ${people}`);
  expect(read({ stoppedAt: null })).toBe(people);
  expect(read({ platform: 'google_ads' })).toBeUndefined();
});

test('a disconnected platform matters only while audiences use it', () => {
  const gone = { state: 'not_connected', connection: null } as const;
  expect(findAccountNotice(account(gone), moments)).toBeUndefined();
  expect(
    findAccountNotice(
      account({ ...gone, audienceCount: 1, stoppedAt: '2026-12-24T09:00:00Z' }),
      moments,
    ),
  ).toMatchObject({
    title: 'Meta is disconnected',
    text: '1 audience stopped updating on 24 December.',
    action: 'Connect Meta',
  });
});

test('a sign-in that ends within seven days is announced', () => {
  expect(findAccountNotice(endingAt('2026-12-30T12:00:00Z', 3), moments)).toEqual({
    platform: 'linkedin',
    tone: 'plain',
    title: 'LinkedIn signs you out on 30 December',
    text: 'Sign in again before then to keep 3 audiences updating.',
    action: 'Sign in again',
  });
  expect(findAccountNotice(endingAt('2027-02-01T12:00:00Z', 3), moments)).toBeUndefined();
});
