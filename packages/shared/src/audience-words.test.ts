import { expect, test } from 'vitest';
import {
  audienceInputSchema,
  estimateInputSchema,
  mostAnswers,
  syncFailures,
  targetStates,
} from './audience-contract.ts';
import type { AudienceSync } from './audience-contract.ts';
import {
  describeDeletionRequest,
  describeFailureNotice,
  describeLeaving,
  describeMatched,
  describePermission,
  describeStillThere,
  describeSync,
  describeSyncFailure,
  describeTarget,
  findAudienceProblems,
} from './audience-words.ts';
import { returnToSchema } from './connection-contract.ts';
import { longestAgreementAnswer } from './list-contract.ts';

const all = { name: true, email: true, phone: true };

test('says every state of an audience', () => {
  const words = targetStates.map((state) => {
    const { badge, words } = describeTarget({ platform: 'meta', state, failure: 'blocked' });
    return [state, badge, words];
  });
  expect(words).toEqual([
    ['list_deleted', 'ended', 'List deleted'],
    ['signed_out', 'failed', 'Meta signed out'],
    ['disconnected', 'failed', 'Meta disconnected'],
    ['sample_data', 'paused', 'Sample data, not sent'],
    ['paused', 'paused', 'Sync paused'],
    ['failed', 'failed', 'Meta blocked it'],
    ['sending', 'running', 'Sending people'],
    ['matching', 'running', 'Matching, up to 1 day'],
    ['no_answer', 'failed', 'No answer from Meta'],
    ['too_small', 'capped', 'Too small for Meta'],
    ['up_to_date', 'done', 'Up to date'],
  ]);
});

test('says how many people a platform still refuses to take out', () => {
  expect(describeStillThere('meta', 3)).toBe(
    '3 people still have to be taken out at Meta. We keep trying. Until then, pause the ads that use this audience in Meta Ads Manager.',
  );
  expect(describeStillThere('linkedin', 1)).toMatch(/^1 person still has to be taken out/);
  expect(describeStillThere('meta', 0)).toBeNull();
  expect(describeStillThere('meta', 3, { isConnected: false })).toBe(
    '3 people still have to be taken out at Meta. Until then, pause the ads that use this audience in Meta Ads Manager.',
  );
});

test('names the limits of LinkedIn and Google Ads', () => {
  const say = (platform: 'google_ads' | 'linkedin', state: 'matching' | 'too_small') =>
    describeTarget({ platform, state, failure: null }).words;
  expect(say('linkedin', 'too_small')).toBe('Too small, needs 300');
  expect(say('google_ads', 'too_small')).toBe('Too small, needs 100');
  expect(say('linkedin', 'matching')).toBe('Matching, up to 2 days');
});

test('says every failure in the table and in the notice', () => {
  expect(syncFailures.map((failure) => describeSyncFailure('meta', failure))).toEqual([
    'Meta signed out',
    'Meta refused access',
    "Meta's terms aren't accepted",
    'Account is closed',
    'Too many audiences',
    'Meta blocked it',
    'In use by an ad',
    "Meta doesn't allow it yet",
    'Meta refused it',
    'No answer from Meta',
  ]);
  expect(describeSyncFailure('google_ads', 'not_eligible')).toBe("Google doesn't allow it yet");
  const notices = syncFailures.map((failure) =>
    describeFailureNotice({
      platform: 'linkedin',
      failure,
      accountName: 'Kestrel Robotics',
      personName: 'Ines Falk',
    }),
  );
  expect(notices).toEqual([
    'Sign in to LinkedIn again to keep this audience updating.',
    "This account doesn't let Ines Falk change audiences. Ask its owner for access, then sync again.",
    "Accept LinkedIn's Custom Audience terms, then sync again.",
    'Kestrel Robotics is closed on LinkedIn. Connect another account.',
    'LinkedIn allows 1,000 audiences in an account. Delete some there, then sync again.',
    'LinkedIn stopped this audience for breaking its rules. See the reason in LinkedIn.',
    'LinkedIn is using this in an ad. Stop the ad there, then delete it again.',
    "LinkedIn doesn't allow customer lists on this account yet. See its requirements.",
    'LinkedIn refused these people. Sync again, and tell us if it stays this way.',
    "LinkedIn didn't answer for a day. We try again at the next check.",
  ]);
});

const sync: AudienceSync = {
  id: '018f3a3e-0000-7000-8000-000000000000',
  platform: 'meta',
  kind: 'daily',
  status: 'finished',
  failure: null,
  startedAt: '2026-12-24T17:40:00Z',
  planned: 0,
  added: 0,
  removed: 0,
  refused: 0,
  notRemoved: 0,
  leftOut: 0,
};

test.each<[string, Partial<AudienceSync>, string]>([
  ['running', { status: 'running', planned: 2100, added: 1200 }, 'Sending, 1,200 of 2,100'],
  ['running before the plan', { status: 'running', planned: null }, 'Sending'],
  ['first', { kind: 'first', added: 5 }, 'Audience made'],
  [
    'first with some left out',
    { kind: 'first', added: 5, leftOut: 1237 },
    'Audience made, 1,237 were left out',
  ],
  ['first for nobody', { kind: 'first', leftOut: 1 }, 'Nobody was sent, 1 was left out'],
  ['no difference', { leftOut: 7 }, 'Nothing had changed'],
  ['changes', { added: 1 }, 'Up to date'],
  ['changes with some left out', { removed: 1, leftOut: 7 }, 'Up to date, 7 were left out'],
  [
    'people who stay by mistake',
    { removed: 2, notRemoved: 1204, leftOut: 7 },
    'Updated, 1,204 could not be taken out, 7 were left out',
  ],
  ['only people who stay by mistake', { notRemoved: 1 }, 'Updated, 1 could not be taken out'],
  [
    'running with people who stay by mistake',
    { status: 'running', planned: 9, removed: 2, notRemoved: 3 },
    'Sending, 5 of 9',
  ],
  ['refused', { added: 9, refused: 3 }, 'Up to date, 3 were refused'],
  ['failed', { status: 'failed', failure: 'refused' }, 'Meta refused it'],
])('says how a sync went: %s', (_, change, words) => {
  expect(describeSync({ ...sync, ...change }).words).toBe(words);
});

test.each([
  [{ count: 1596, isExact: true }, 2100, '1,596, 76%'],
  [{ count: 1092, isExact: false }, 2100, 'About 1,100, 52%'],
  [{ count: 68, isExact: false }, 400, 'About 68, 17%'],
  [{ count: 1, isExact: true }, 2100, '1, Under 1%'],
  [{ count: 0, isExact: true }, 0, '0, 0%'],
  [null, 2100, ''],
])('describes how many matched', (matched, leadCount, words) => {
  expect(describeMatched({ matched, leadCount })).toBe(words);
});

const input = {
  name: 'Buyers',
  platforms: ['linkedin' as const, 'google_ads' as const],
  match: { name: true, email: false, phone: false },
};

test('asks for a way every platform can use, and never for a tick', () => {
  expect(findAudienceProblems(input)).toEqual([
    { field: 'match', message: 'Google Ads needs work email or phone.' },
  ]);
  expect(findAudienceProblems({ ...input, match: all })).toEqual([]);
  expect(
    findAudienceProblems({ ...input, platforms: [], match: { ...input.match, name: false } }),
  ).toEqual([
    { field: 'platforms', message: 'Choose where to send it.' },
    { field: 'match', message: 'Choose at least one.' },
  ]);
  const phoneOnly = { name: false, email: false, phone: true };
  expect(findAudienceProblems({ ...input, match: phoneOnly })).toEqual([
    { field: 'match', message: 'LinkedIn needs work email, or name and company.' },
  ]);
});

test('says that names go to LinkedIn as they are, only when they do', () => {
  expect(describePermission(['meta'])).not.toContain('LinkedIn');
  expect(describePermission(['meta', 'linkedin'])).toContain(
    'Names, companies and job titles go to LinkedIn as they are.',
  );
});

const noTicks = { answers: [], usNotice: false, google: false };

function readTicks(ticks?: object) {
  return audienceInputSchema.safeParse({ ...input, ticks }).data?.ticks;
}

test('an old form that still sends its own tick gives none', () => {
  const old = { ...input, hasPermission: true, hasGooglePermission: true };
  expect(audienceInputSchema.parse(old)).toEqual({ ...input, ticks: noTicks });
});

test('takes the answers as they are written, and refuses what no lead can hold', () => {
  const longest = 'x'.repeat(longestAgreementAnswer);
  const answers = ['On paper', 'on paper', 'On  paper', longest, 'على ورقة'];
  expect(readTicks({ answers })).toEqual({ ...noTicks, answers });
  const most = Array.from({ length: mostAnswers }, (_, index) => `Answer ${index}`);
  expect(readTicks({ answers: most })?.answers).toHaveLength(500);
  for (const refused of [
    ['On paper', 'On paper'],
    [' '],
    [''],
    ['On\0paper'],
    [`${longest}x`],
    [1],
    [...most, 'One more'],
  ]) {
    expect(readTicks({ answers: refused })).toBeUndefined();
  }
});

test('an estimate is for a list, or for the people of an audience without one', () => {
  const request = { platforms: ['meta'], match: all };
  const id = '018f3a3e-1111-7000-8000-000000000000';
  const isRead = (change: object) =>
    estimateInputSchema.safeParse({ ...request, ...change }).success;
  expect([isRead({ listId: id }), isRead({ listId: null, audienceId: id })]).toEqual([true, true]);
  expect([isRead({ listId: null }), isRead({ audienceId: id })]).toEqual([false, false]);
});

test('refuses a platform given twice', () => {
  expect(audienceInputSchema.safeParse({ ...input, platforms: ['meta', 'meta'] }).success).toBe(
    false,
  );
});

test('returns only to the pages that connect an account', () => {
  const id = '018f3a3e-1111-7000-8000-000000000000';
  const allowed = [
    '/ads',
    '/ads/new',
    `/ads/new?list=${id}`,
    `/ads/${id}`,
    `/ads/${id}/settings`,
    '/settings/integrations',
    '/settings/connected-accounts',
    '/signals/new/meeting',
    `/signals/${id}`,
    `/workflows/${id}`,
  ];
  const refused = [
    '',
    '/',
    '//evil.example',
    'https://evil.example/ads',
    '/ads/../logout',
    `/ads/${id}\n`,
    '/ads/new?list=x',
  ];
  expect(allowed.filter((path) => !returnToSchema.safeParse(path).success)).toEqual([]);
  expect(refused.filter((path) => returnToSchema.safeParse(path).success)).toEqual([]);
});

test('says how many people still have to leave a platform that signed out', () => {
  expect(describeLeaving('meta', 0)).toBeNull();
  expect(describeLeaving('meta', 3)).toBe(
    '3 people still have to be taken out at Meta. Sign in again, and we take them out first. Until then, pause the ads that use this audience in Meta Ads Manager.',
  );
  expect(describeLeaving('linkedin', 1)).toBe(
    '1 person still has to be taken out at LinkedIn. Sign in again, and we take them out first. Until then, pause the ads that use this audience in LinkedIn Campaign Manager.',
  );
  expect(describeLeaving('google_ads', 1200)).toBe(
    '1,200 people still have to be taken out at Google Ads. Sign in again, and we take them out first. Until then, pause the ads that use this audience in Google Ads.',
  );
});

test('asks an ad platform in writing to delete the details of people who withdrew', () => {
  expect(describeDeletionRequest('2 January 2027')).toBe(
    'On 2 January 2027 we removed people from the customer list audience [name] in the ad account [number], because they withdrew their agreement. Please delete every copy of their contact details that you still hold, and confirm this in writing.',
  );
});
