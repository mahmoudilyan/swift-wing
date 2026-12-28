import type { PlatformConnection } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { describeAccountRow, describeDisconnect, findAccountNotice } from './describe-accounts.ts';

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

test.each<[PlatformConnection, string, boolean]>([
  [account({ audienceCount: 3 }), 'Kestrel Robotics. Used by 3 audiences', false],
  [account({ audienceCount: 1 }), 'Kestrel Robotics. Used by 1 audience', false],
  [account(), 'Kestrel Robotics. Not used yet', false],
  [
    account({ platform: 'hubspot', workflowCount: 2 }, 'kestrel-robotics'),
    'kestrel-robotics. Used by 2 workflows',
    false,
  ],
  [
    signedOut({ platform: 'slack', workflowCount: 1 }),
    'Signed out on 24 December. 1 workflow is failing',
    true,
  ],
  [
    signedOut({ platform: 'slack', workflowCount: 2 }),
    'Signed out on 24 December. 2 workflows are failing',
    true,
  ],
  [
    signedOut({ audienceCount: 2 }),
    'Signed out on 24 December. 2 audiences stopped updating',
    true,
  ],
  [signedOut({}), 'Signed out on 24 December', true],
  [
    account({ platform: 'hubspot', state: 'not_connected', connection: null }),
    'Creates and updates contacts',
    false,
  ],
  [account({ state: 'not_set_up', connection: null }), 'Not set up on this server', false],
  [
    endingAt('2027-01-02T11:00:00Z', 2),
    'Kestrel Robotics EMEA. Signs you out on 2 January 2027',
    false,
  ],
  [endingAt('2027-01-02T13:00:00Z', 2), 'Kestrel Robotics EMEA. Used by 2 audiences', false],
])('an account says %#', (shown, note, isFailed) => {
  expect(describeAccountRow(shown, moments)).toEqual({ note, isFailed });
});

test('one notice says that a platform signed out, and since when', () => {
  expect(findAccountNotice(signedOut({ audienceCount: 2 }), moments)).toEqual({
    platform: 'meta',
    tone: 'failed',
    title: 'Meta signed you out',
    text: '2 audiences stopped updating on 24 December.',
    action: 'Sign in to Meta again',
  });
  expect(findAccountNotice(signedOut({ audienceCount: 2 }), moments, true)?.text).toBe(
    'It stopped updating on 24 December.',
  );
  expect(findAccountNotice(signedOut({}), moments)?.text).toBeUndefined();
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

test('disconnecting names what stops', () => {
  expect(describeDisconnect(account({ audienceCount: 3 }))).toBe(
    '3 audiences stop updating. People already in them stay there, and your ads keep running.',
  );
  expect(describeDisconnect(account({ platform: 'hubspot', workflowCount: 2 }))).toBe(
    '2 workflows stop at their HubSpot step until you connect it again.',
  );
  expect(describeDisconnect(account({ platform: 'slack', workflowCount: 1 }))).toBe(
    '1 workflow stops at its Slack step until you connect it again.',
  );
  expect(describeDisconnect(account())).toBe('No audience uses Meta now.');
});
