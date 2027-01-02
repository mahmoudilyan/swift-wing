import type { AudienceDetail, AudienceSync, AudienceTarget } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import {
  describeBar,
  describeDeletion,
  describeMatchTitle,
  describeSyncNote,
  describeWays,
  findSyncState,
  listFailureNotices,
} from './describe-audience.ts';

const id = '7f0f6f5e-8f3a-4c39-9f5b-0f5f0f0f0f0f';
const linkedin: AudienceTarget = {
  id,
  platform: 'linkedin',
  accountName: 'Kestrel Robotics EMEA',
  state: 'up_to_date',
  failure: null,
  matched: { count: 312, isExact: true },
  leadCount: 400,
  leavingCount: 0,
  lastSyncedAt: null,
  isConnected: true,
  isRemoved: false,
};
const meta: AudienceTarget = {
  ...linkedin,
  platform: 'meta',
  matched: { count: 68, isExact: false },
};
const audience: AudienceDetail = {
  id,
  name: 'Freight buyers',
  list: { id, name: 'Freight buyers', isDeleted: false },
  targets: [linkedin, meta],
  match: { name: true, email: true, phone: false },
  isPaused: false,
  isDeleted: false,
  dailyMinute: 1000,
  createdByName: 'Ines Falk',
  createdAt: '2026-12-19T09:52:00Z',
  hasCompanyCountries: true,
  closingCountries: [],
  leftOut: [],
  unconfirmed: [],
};

test('a bar shows the people matched, or why there is no number', () => {
  expect(describeMatchTitle(audience.targets)).toBe('People matched, of 400 leads');
  expect(describeBar(linkedin)).toEqual({ value: '312, 78%', share: 0.78 });
  expect(describeBar(meta)).toEqual({ value: 'About 68, 17%', share: 0.17 });
  expect(describeBar({ ...linkedin, matched: null, state: 'matching' })).toEqual({
    value: 'Matching, up to 2 days',
    share: 0,
  });
  expect(
    describeBar({ ...linkedin, matched: { count: 212, isExact: true }, state: 'too_small' }).value,
  ).toBe('212, 53%, needs 300');
  expect(describeBar({ ...meta, state: 'too_small' }).value).toBe('About 68, 17%, too small');
  expect(describeBar({ ...meta, state: 'signed_out' }).value).toBe('Meta signed out');
});

test('the ways of matching read as one sentence', () => {
  expect(describeWays(audience.match)).toBe('Email, name and company');
  expect(describeWays({ name: false, email: false, phone: true })).toBe('Phone');
});

test('a sync says how many were added, removed and left out, once it has counted', () => {
  const sync: AudienceSync = {
    ...{ id, platform: 'meta', kind: 'daily', status: 'finished', failure: null },
    ...{ startedAt: '2027-01-02T10:00:00Z', planned: 6, added: 5, removed: 1 },
    ...{ refused: 0, notRemoved: 0, leftOut: 1886 },
  };
  expect(describeSyncNote(sync)).toBe('Meta, 5 added, 1 removed, 1,886 left out');
  expect(describeSyncNote({ ...sync, planned: 0, added: 0, removed: 0 })).toBe(
    'Meta, 0 added, 0 removed, 1,886 left out',
  );
  expect(describeSyncNote({ ...sync, planned: null, added: 0, removed: 0, leftOut: 0 })).toBe(
    'Meta, 0 added, 0 removed',
  );
});

test('a sync needs a list, a usable account and no pause', () => {
  const stopped = { ...linkedin, state: 'signed_out' } as const;
  expect(findSyncState(audience)).toEqual({ canSync: true, isSyncing: false });
  expect(findSyncState({ ...audience, isPaused: true }).canSync).toBe(false);
  expect(findSyncState({ ...audience, list: null }).canSync).toBe(false);
  expect(findSyncState({ ...audience, targets: [stopped] }).canSync).toBe(false);
  expect(findSyncState({ ...audience, targets: [stopped, meta] }).canSync).toBe(true);
  expect(findSyncState({ ...audience, targets: [{ ...meta, state: 'sending' }] }).isSyncing).toBe(
    true,
  );
});

test('a failure says what to do, with a link when the platform asks for something', () => {
  const fail = (failure: AudienceTarget['failure']) =>
    listFailureNotices([{ ...meta, state: 'failed', failure }, linkedin])[0];
  expect(fail('terms_not_accepted')).toMatchObject({
    title: "Meta's terms aren't accepted",
    link: { words: "Open Meta's terms" },
  });
  expect(fail('not_eligible')?.link?.words).toBe("Open Google's requirements");
  expect(fail('refused')?.link).toBeUndefined();
  expect(listFailureNotices([linkedin])).toEqual([]);
});

test.each(['paused', 'list_deleted'] as const)(
  'says why people are still there when a platform refuses to take them out (%s)',
  (state) => {
    const waiting = { ...meta, state, failure: 'no_permission', leavingCount: 3 } as const;
    expect(listFailureNotices([waiting, linkedin])).toMatchObject([
      {
        title: 'Meta refused access',
        text: '3 people still have to be taken out at Meta. We keep trying. Until then, pause the ads that use this audience in Meta Ads Manager.',
      },
    ]);
  },
);

test('a failure also counts the people who still have to leave', () => {
  const stuck = { ...meta, state: 'failed', failure: 'in_use', leavingCount: 2 } as const;
  const text = listFailureNotices([stuck])[0]?.text;
  expect(text).toMatch(/^Meta is using this in an ad\..* 2 people still have to be taken out/);
});

test.each(['in_use', 'refused'] as const)(
  'does not promise to keep trying while nobody is signed in (%s)',
  (failure) => {
    const stuck = {
      ...meta,
      state: 'failed',
      failure,
      leavingCount: 2,
      isConnected: false,
    } as const;
    const [notice] = listFailureNotices([stuck]);
    expect(notice?.text).toMatch(
      / 2 people still have to be taken out at Meta\. Until then, pause the ads that use this audience in Meta Ads Manager\.$/,
    );
    expect(notice?.text).not.toContain('We keep trying');
  },
);

test('deleting names what goes and what stays', () => {
  expect(describeDeletion(audience.targets)).toEqual([
    'Swiftwing deletes it on LinkedIn and Meta too. Ads that use it stop finding people.',
  ]);
  expect(describeDeletion([{ ...linkedin, state: 'signed_out' }])).toEqual([
    'LinkedIn is signed out, so its audience stays there.',
  ]);
  expect(describeDeletion([linkedin, { ...meta, state: 'disconnected' }])).toEqual([
    'Swiftwing deletes it on LinkedIn too. Ads that use it stop finding people.',
    'Meta is disconnected, so its audience stays there.',
  ]);
});
