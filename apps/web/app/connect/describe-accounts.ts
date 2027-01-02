import { describeLeaving, platformLabels } from '@swift-wing/shared';
import type { AudienceTarget, Platform, PlatformConnection } from '@swift-wing/shared';
import { describeLongDay } from '../describe-time.ts';
import type { Moments } from '../describe-time.ts';
import { formatCount } from '../format-count.ts';
import { describeConnect, describeSignInAgain } from './connect-names.ts';

const dayMs = 86_400_000;
const warningDays = 7;

export const notSetUp = 'Not set up on this server';

export const calendlyReach =
  'If you are an owner or admin in Calendly, this covers the meetings of everybody in your organization';

export const connectNotes: Record<Platform, string> = {
  linkedin: 'Matches by work email, or by name and company',
  meta: 'Facebook and Instagram. Matches by email or phone',
  google_ads: 'Matches by email or phone',
  hubspot: 'Creates and updates contacts',
  slack: 'Posts messages to a channel',
  calendly: `Reads who books or cancels a meeting, and when it starts. Changes nothing there. ${calendlyReach}.`,
};

export type AccountAction = { words: string; label: string };

export function findAccountAction({ platform, state }: PlatformConnection): AccountAction {
  return state === 'signed_out'
    ? { words: 'Sign in again', label: describeSignInAgain(platform) }
    : { words: 'Connect', label: describeConnect(platform) };
}

export function findSignInEnd({ connection, state }: PlatformConnection, { now }: Moments) {
  const endsAt = connection?.signInEndsAt ?? null;
  const isSoon =
    endsAt !== null && new Date(endsAt).getTime() - now.getTime() <= warningDays * dayMs;
  return state === 'connected' && isSoon ? endsAt : null;
}

export function describeSignedOut({ connection }: PlatformConnection, moments: Moments) {
  const signedOutAt = connection?.signedOutAt ?? null;
  return signedOutAt === null
    ? 'Signed out'
    : `Signed out on ${describeLongDay(signedOutAt, moments)}`;
}

export type AccountNotice = {
  platform: Platform;
  tone: 'failed' | 'plain';
  title: string;
  text: string | undefined;
  action: string;
};

function describeStopped(
  { audienceCount, stoppedAt }: PlatformConnection,
  moments: Moments,
  isForOne: boolean,
) {
  if (stoppedAt === null || audienceCount === 0) {
    return undefined;
  }
  const subject = isForOne ? 'It' : formatCount(audienceCount, 'audience');
  return `${subject} stopped updating on ${describeLongDay(stoppedAt, moments)}.`;
}

function describeWarning({ audienceCount }: PlatformConnection, isForOne: boolean) {
  if (audienceCount === 0) {
    return undefined;
  }
  const subject = isForOne ? 'this audience' : formatCount(audienceCount, 'audience');
  return `Sign in again before then to keep ${subject} updating.`;
}

export type LeavingPeople = Pick<AudienceTarget, 'leavingCount' | 'platform'>;

function describeWhoLeaves({ platform }: PlatformConnection, targets: readonly LeavingPeople[]) {
  const target = targets.find((one) => one.platform === platform);
  return target && describeLeaving(target.platform, target.leavingCount);
}

export function findAccountNotice(
  account: PlatformConnection,
  moments: Moments,
  targets?: readonly LeavingPeople[],
): AccountNotice | undefined {
  const isForOne = targets !== undefined;
  const { audienceCount, platform, state } = account;
  const label = platformLabels[platform];
  if (state === 'signed_out') {
    const stopped = describeStopped(account, moments, isForOne);
    const leaving = describeWhoLeaves(account, targets ?? []);
    return {
      platform,
      tone: 'failed',
      title: `${label} signed you out`,
      text: [stopped, leaving].filter(Boolean).join(' ') || undefined,
      action: `Sign in to ${label} again`,
    };
  }
  if (state === 'not_connected' && audienceCount > 0) {
    return {
      platform,
      tone: 'failed',
      title: `${label} is disconnected`,
      text: describeStopped(account, moments, isForOne),
      action: describeConnect(platform),
    };
  }
  const endsAt = findSignInEnd(account, moments);
  return endsAt === null
    ? undefined
    : {
        platform,
        tone: 'plain',
        title: `${label} signs you out on ${describeLongDay(endsAt, moments)}`,
        text: describeWarning(account, isForOne),
        action: 'Sign in again',
      };
}
