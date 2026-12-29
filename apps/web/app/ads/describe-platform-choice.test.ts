import type { PlatformConnection } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import {
  describeList,
  describeMatchLimits,
  describePlatformChoice,
} from './describe-platform-choice.ts';

const moments = { now: new Date('2026-12-26T12:00:00Z'), timeZone: 'UTC' };
const account: PlatformConnection = {
  platform: 'meta',
  state: 'connected',
  connection: {
    id: '7f0f6f5e-8f3a-4c39-9f5b-0f5f0f0f0f0f',
    accountName: 'Kestrel Robotics',
    signedOutAt: null,
    signInEndsAt: null,
  },
  needsSignIn: false,
  meetingsOf: null,
  audienceCount: 1,
  workflowCount: 0,
  stoppedAt: null,
};
const choice = { account, isChosen: true, isKept: false, moments, needsDetails: false };

test('a platform says which account is used and what it still needs', () => {
  expect(describePlatformChoice(choice)).toBe('Kestrel Robotics');
  expect(describePlatformChoice({ ...choice, needsDetails: true })).toBe(
    'Kestrel Robotics. Needs an email or a phone',
  );
  expect(
    describePlatformChoice({
      ...choice,
      account: { ...account, platform: 'linkedin' },
      needsDetails: true,
    }),
  ).toBe('Kestrel Robotics');
});

test('a platform that cannot be used says why', () => {
  const show = (change: Partial<PlatformConnection>) =>
    describePlatformChoice({ ...choice, account: { ...account, ...change } });
  expect(show({ state: 'not_set_up', connection: null })).toBe('Not set up on this server');
  expect(show({ state: 'not_connected', connection: null })).toBe(
    'Facebook and Instagram. Matches by email or phone',
  );
  expect(
    show({
      state: 'signed_out',
      connection: {
        id: '7f0f6f5e-8f3a-4c39-9f5b-0f5f0f0f0f0f',
        accountName: 'Kestrel Robotics',
        signedOutAt: '2026-12-24T10:00:00Z',
        signInEndsAt: null,
      },
    }),
  ).toBe('Signed out on 24 December');
});

test('a platform that is taken away says what happens to its audience', () => {
  const removed = { ...choice, isChosen: false, isKept: true };
  expect(describePlatformChoice(removed)).toBe(
    "Kestrel Robotics. Meta's audience is deleted when you save.",
  );
  expect(
    describePlatformChoice({ ...removed, account: { ...account, state: 'signed_out' } }),
  ).toContain('Meta is signed out, so its audience stays there.');
  expect(
    describePlatformChoice({
      ...removed,
      account: { ...account, state: 'not_connected', connection: null },
    }),
  ).toContain('Meta is disconnected, so its audience stays there.');
});

test('ways a platform cannot match by are named', () => {
  const match = { name: true, email: true, phone: true };
  expect(describeMatchLimits(['linkedin', 'meta', 'google_ads'], match)).toEqual([
    "LinkedIn can't match by phone.",
    "Meta and Google Ads can't match by name and company.",
  ]);
  expect(describeMatchLimits(['meta'], match)).toEqual(["Meta can't match by name and company."]);
  expect(describeMatchLimits(['linkedin'], { ...match, phone: false })).toEqual([]);
});

test('a list says how many people can join', () => {
  expect(describeList(0, '0 leads')).toBe('0 leads. People join as they are added to this list.');
  expect(describeList(2100, '2,100 leads')).toBe(
    '2,100 leads. People join and leave the audience as this list changes.',
  );
});
