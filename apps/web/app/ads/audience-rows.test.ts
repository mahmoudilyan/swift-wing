import type { AudienceSummary, AudienceTarget } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import {
  describePhoneNote,
  describeRowCount,
  filterRows,
  listRows,
  readFilter,
  writeFilter,
} from './audience-rows.ts';

function target(change: Partial<AudienceTarget>): AudienceTarget {
  return {
    id: '0193b4c0-0000-7000-8000-000000000001',
    platform: 'linkedin',
    accountName: 'Kestrel Robotics EMEA',
    state: 'up_to_date',
    failure: null,
    matched: null,
    leadCount: 400,
    leavingCount: 0,
    isConnected: true,
    lastSyncedAt: null,
    isRemoved: false,
    ...change,
  };
}

function audience(name: string, list: string, targets: AudienceTarget[]): AudienceSummary {
  const id = '0193b4c0-0000-7000-8000-000000000002';
  return { id, name, list: { id, name: list, isDeleted: false }, targets };
}

const rows = listRows([
  audience('Freight buyers', 'Buyers, EU', [
    target({}),
    target({ platform: 'meta', state: 'signed_out' }),
  ]),
  audience('Verified contacts', 'Every list', [
    target({ platform: 'google_ads', state: 'matching' }),
  ]),
]);

function find(query: string) {
  return filterRows(rows, readFilter(new URLSearchParams(query))).map(
    (row) => `${row.audience.name}, ${row.target.platform}`,
  );
}

test('the count is one for each audience and platform', () => {
  expect(describeRowCount(rows)).toBe('3 on 3 platforms');
  expect(describeRowCount(rows.slice(0, 1))).toBe('1 on 1 platform');
  expect(describeRowCount([])).toBeUndefined();
});

test.each([
  ['', ['Freight buyers, linkedin', 'Freight buyers, meta', 'Verified contacts, google_ads']],
  ['q=FREIGHT', ['Freight buyers, linkedin', 'Freight buyers, meta']],
  ['q=every+list', ['Verified contacts, google_ads']],
  ['platform=meta&platform=google_ads', ['Freight buyers, meta', 'Verified contacts, google_ads']],
  ['status=needs_attention', ['Freight buyers, meta']],
  ['q=freight&status=matching', []],
  [
    'platform=friendster',
    ['Freight buyers, linkedin', 'Freight buyers, meta', 'Verified contacts, google_ads'],
  ],
])('?%s finds %j', (query, found) => {
  expect(find(query)).toEqual(found);
});

test('the filter keeps the other words of the address', () => {
  const next = writeFilter(new URLSearchParams('made=1&q=old&status=paused'), {
    search: 'buyers',
    platforms: ['meta', 'linkedin'],
    statuses: [],
  });

  expect(next.toString()).toBe('made=1&q=buyers&platform=linkedin&platform=meta');
});

test('a phone reads the matches and the leads in one line', () => {
  expect(describePhoneNote(target({ matched: { count: 312, isExact: true } }))).toBe(
    'LinkedIn, 312 of 400 matched',
  );
  expect(
    describePhoneNote(
      target({ platform: 'meta', leadCount: 2100, matched: { count: 1123, isExact: false } }),
    ),
  ).toBe('Meta, about 1,100 of 2,100 matched');
  expect(describePhoneNote(target({ platform: 'google_ads' }))).toBe('Google Ads, 400 leads');
});
