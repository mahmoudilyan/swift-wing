import type { LeftOutGroup } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { describeLeftOutTitle, describeMore, joinSameGroups } from './describe-left-out.ts';

const closed: LeftOutGroup = { country: 'SA', reason: 'closed', count: 1702 };
const undated: LeftOutGroup = { country: null, reason: 'no_agreement', count: 184 };
const meta = { platform: 'meta' as const, groups: [closed, undated] };
const google = { platform: 'google_ads' as const, groups: [closed, undated] };
const linkedin = { platform: 'linkedin' as const, groups: [closed] };

test('platforms that leave out the same leads are shown once', () => {
  expect(joinSameGroups([linkedin, meta, google])).toEqual([
    { platforms: ['linkedin'], groups: [closed] },
    { platforms: ['meta', 'google_ads'], groups: [closed, undated] },
  ]);
  const at = (countedAt: string) => ({ ...meta, countedAt });
  const morning = '2027-01-02T08:00:00Z';
  const evening = '2027-01-02T20:00:00Z';
  expect(
    joinSameGroups([at(morning), { ...google, countedAt: morning }]).map((one) => one.platforms),
  ).toEqual([['meta', 'google_ads']]);
  expect(joinSameGroups([at(morning), { ...google, countedAt: evening }])).toHaveLength(2);
});

test('the title counts the leads, and names the platforms when there are more', () => {
  const both = { platforms: ['meta' as const, 'google_ads' as const], groups: [closed, undated] };
  expect(describeLeftOutTitle({ platforms: ['meta'], groups: both.groups }, 1)).toBe(
    '1,886 leads are left out',
  );
  expect(describeLeftOutTitle(both, 2)).toBe('1,886 leads are left out at Meta and Google Ads');
  expect(describeLeftOutTitle({ platforms: ['meta'], groups: [{ ...closed, count: 1 }] }, 2)).toBe(
    '1 lead is left out at Meta',
  );
  expect(describeLeftOutTitle({ platforms: ['meta'], groups: [] }, 1)).toBe(
    'No leads are left out',
  );
});

test('the button for the rest counts groups and not people', () => {
  expect([1, 12].map(describeMore)).toEqual(['and 1 more group', 'and 12 more groups']);
});
