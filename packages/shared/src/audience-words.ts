import type {
  AudienceInput,
  AudienceMatch,
  AudienceSync,
  AudienceTarget,
  SyncFailureKind,
} from './audience-contract.ts';
import { platformLabels } from './workflow-context.ts';
import type { AdPlatform } from './workflow-context.ts';

export type StatusBadge = 'done' | 'running' | 'failed' | 'paused' | 'ended' | 'capped';
export type StatusWords = { badge: StatusBadge; words: string };
type Target = Pick<AudienceTarget, 'failure' | 'platform' | 'state'>;

export const minimumPeople: Record<AdPlatform, number | null> = {
  linkedin: 300,
  meta: null,
  google_ads: 100,
};
export const matchingDays: Record<AdPlatform, string> = {
  linkedin: '2 days',
  meta: '1 day',
  google_ads: '2 days',
};

const numbers = new Intl.NumberFormat('en-US');

const failureWords: Record<SyncFailureKind, (label: string) => string> = {
  signed_out: (label) => `${label} signed out`,
  no_permission: (label) => `${label} refused access`,
  terms_not_accepted: (label) => `${label}'s terms aren't accepted`,
  account_closed: () => 'Account is closed',
  too_many_audiences: () => 'Too many audiences',
  blocked: (label) => `${label} blocked it`,
  in_use: () => 'In use by an ad',
  not_eligible: (label) => `${label} doesn't allow it yet`,
  refused: (label) => `${label} refused it`,
  no_answer: (label) => `No answer from ${label}`,
};

export function describeSyncFailure(platform: AdPlatform, failure: SyncFailureKind) {
  const label = platform === 'google_ads' && failure === 'not_eligible' ? 'Google' : undefined;
  return failureWords[failure](label ?? platformLabels[platform]);
}

function describeTooSmall(platform: AdPlatform) {
  const minimum = minimumPeople[platform];
  return minimum === null
    ? `Too small for ${platformLabels[platform]}`
    : `Too small, needs ${minimum}`;
}

export function describeTarget({ platform, state, failure }: Target): StatusWords {
  const label = platformLabels[platform];
  const words: Record<AudienceTarget['state'], StatusWords> = {
    list_deleted: { badge: 'ended', words: 'List deleted' },
    signed_out: { badge: 'failed', words: `${label} signed out` },
    disconnected: { badge: 'failed', words: `${label} disconnected` },
    sample_data: { badge: 'paused', words: 'Sample data, not sent' },
    paused: { badge: 'paused', words: 'Sync paused' },
    failed: { badge: 'failed', words: describeSyncFailure(platform, failure ?? 'no_answer') },
    sending: { badge: 'running', words: 'Sending people' },
    matching: { badge: 'running', words: `Matching, up to ${matchingDays[platform]}` },
    no_answer: { badge: 'failed', words: `No answer from ${label}` },
    too_small: { badge: 'capped', words: describeTooSmall(platform) },
    up_to_date: { badge: 'done', words: 'Up to date' },
  };
  return words[state];
}

export type FailureNotice = {
  platform: AdPlatform;
  failure: SyncFailureKind;
  accountName: string | null;
  personName: string | null;
};

export function describeFailureNotice(notice: FailureNotice): string {
  const label = platformLabels[notice.platform];
  const account = notice.accountName ?? 'This account';
  const person = notice.personName ?? 'the person who signed in';
  const texts: Record<SyncFailureKind, string> = {
    signed_out: `Sign in to ${label} again to keep this audience updating.`,
    no_permission: `This account doesn't let ${person} change audiences. Ask its owner for access, then sync again.`,
    terms_not_accepted: `Accept ${label}'s Custom Audience terms, then sync again.`,
    account_closed: `${account} is closed on ${label}. Connect another account.`,
    too_many_audiences: `${label} allows 1,000 audiences in an account. Delete some there, then sync again.`,
    blocked: `${label} stopped this audience for breaking its rules. See the reason in ${label}.`,
    in_use: `${label} is using this in an ad. Stop the ad there, then delete it again.`,
    not_eligible: `${label} doesn't allow customer lists on this account yet. See its requirements.`,
    refused: `${label} refused these people. Sync again, and tell us if it stays this way.`,
    no_answer: `${label} didn't answer for a day. We try again at the next check.`,
  };
  return texts[notice.failure];
}

function listMissingDetails(platform: AdPlatform, match: AudienceMatch) {
  const name = platform === 'linkedin' && match.name;
  const phone = platform !== 'linkedin' && match.phone;
  if (name) {
    return match.email ? 'email, or name and company' : 'name and company';
  }
  if (phone) {
    return match.email ? 'email or phone' : 'phone';
  }
  return 'email';
}

function describeMissing(count: number, platform: AdPlatform, match: AudienceMatch) {
  const details = listMissingDetails(platform, match);
  const limit = platform === 'google_ads' ? ' Google Ads takes' : '';
  return `${numbers.format(count)} had no ${details}${limit}`;
}

function describeProgress({ planned, added, removed, refused }: AudienceSync) {
  if (planned === null || planned === 0) {
    return 'Sending';
  }
  const done = Math.min(added + removed + refused, planned);
  return `Sending, ${numbers.format(done)} of ${numbers.format(planned)}`;
}

function describeFinished(sync: AudienceSync) {
  if (sync.kind === 'first') {
    return 'Audience made';
  }
  const isSame = sync.kind !== 'repair' && sync.added + sync.removed + sync.refused === 0;
  return isSame ? 'Nothing had changed' : 'Up to date';
}

export function describeSync(sync: AudienceSync, match: AudienceMatch): StatusWords {
  if (sync.status === 'running') {
    return { badge: 'running', words: describeProgress(sync) };
  }
  if (sync.status === 'failed') {
    return {
      badge: 'failed',
      words: describeSyncFailure(sync.platform, sync.failure ?? 'no_answer'),
    };
  }
  const finished = describeFinished(sync);
  const isSame = finished === 'Nothing had changed';
  const notes = [
    ...(sync.refused > 0 ? [`${numbers.format(sync.refused)} were refused`] : []),
    ...(sync.withoutDetails > 0 && !isSame
      ? [describeMissing(sync.withoutDetails, sync.platform, match)]
      : []),
  ];
  return { badge: 'done', words: [finished, ...notes].join(', ') };
}

export function roundToTwoDigits(count: number) {
  const step = 10 ** Math.max(0, String(Math.trunc(count)).length - 2);
  return Math.round(count / step) * step;
}

function describeShare(count: number, total: number) {
  if (total === 0 || count === 0) {
    return '0%';
  }
  const share = Math.min(100, Math.floor((count / total) * 100));
  return share === 0 ? 'Under 1%' : `${share}%`;
}

export function describeMatched({
  matched,
  leadCount,
}: Pick<AudienceTarget, 'leadCount' | 'matched'>) {
  if (matched === null) {
    return '';
  }
  const share = describeShare(matched.count, leadCount);
  return matched.isExact
    ? `${numbers.format(matched.count)}, ${share}`
    : `About ${numbers.format(roundToTwoDigits(matched.count))}, ${share}`;
}

export const permissionLabel = "We are allowed to use these people's details for ads";
export const googlePermissionLabel =
  "These people gave us their details directly, those in Europe agreed to ads, and we accept Google's Customer Match policy";
const hashedNote =
  'Emails and phones are hashed before they leave Swiftwing. People who asked not to be contacted are never sent.';
const linkedinNote = 'Names, companies and job titles go to LinkedIn as they are.';

export function describePermission(platforms: readonly AdPlatform[]) {
  return platforms.includes('linkedin') ? `${hashedNote} ${linkedinNote}` : hashedNote;
}

export function findUnusablePlatforms({
  platforms,
  match,
}: Pick<AudienceInput, 'match' | 'platforms'>): AdPlatform[] {
  return platforms.filter((platform) =>
    platform === 'linkedin' ? !match.email && !match.name : !match.email && !match.phone,
  );
}

export type AudienceProblem = {
  field: 'match' | 'permission' | 'googlePermission' | 'platforms';
  message: string;
};

type AudienceChoices = Pick<
  AudienceInput,
  'hasGooglePermission' | 'hasPermission' | 'match' | 'platforms'
>;

const permissionMessage = 'Tick this to go on. You need their permission, or another legal reason.';

function findMatchProblems(input: AudienceChoices): AudienceProblem[] {
  const { email, name, phone } = input.match;
  if (!email && !name && !phone) {
    return [{ field: 'match', message: 'Choose at least one.' }];
  }
  return findUnusablePlatforms(input).map((platform) => {
    const needs =
      platform === 'linkedin' ? 'work email, or name and company' : 'work email or phone';
    return { field: 'match', message: `${platformLabels[platform]} needs ${needs}.` };
  });
}

export function findAudienceProblems(input: AudienceChoices): AudienceProblem[] {
  const { platforms, hasPermission, hasGooglePermission } = input;
  const needsGoogle = platforms.includes('google_ads') && !hasGooglePermission;
  const found: (AudienceProblem | false)[] = [
    platforms.length === 0 && { field: 'platforms', message: 'Choose where to send it.' },
    ...findMatchProblems(input),
    !hasPermission && { field: 'permission', message: permissionMessage },
    needsGoogle && { field: 'googlePermission', message: permissionMessage },
  ];
  return found.filter((problem) => problem !== false);
}
