import { platformLabels } from '@swift-wing/shared';
import type { Platform, PlatformConnection } from '@swift-wing/shared';
import { describeLongDay } from '../describe-time.ts';
import type { Moments } from '../describe-time.ts';
import { formatCount } from '../format-count.ts';
import { describeConnect, describeSignInAgain } from './connect-names.ts';

const dayMs = 86_400_000;
const warningDays = 7;

export const notSetUp = 'Not set up on this server';

export const connectNotes: Record<Platform, string> = {
  linkedin: 'Matches by work email, or by name and company',
  meta: 'Facebook and Instagram. Matches by email or phone',
  google_ads: 'Matches by email or phone',
  hubspot: 'Creates and updates contacts',
  slack: 'Posts messages to a channel',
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

function isForWorkflows(platform: Platform) {
  return platform === 'hubspot' || platform === 'slack';
}

function describeUse({ audienceCount, platform, workflowCount }: PlatformConnection) {
  const uses = isForWorkflows(platform)
    ? { count: workflowCount, noun: 'workflow' }
    : { count: audienceCount, noun: 'audience' };
  return uses.count === 0 ? 'Not used yet' : `Used by ${formatCount(uses.count, uses.noun)}`;
}

function describeLoss({ audienceCount, platform, workflowCount }: PlatformConnection) {
  if (isForWorkflows(platform)) {
    const verb = workflowCount === 1 ? 'is' : 'are';
    return workflowCount === 0
      ? undefined
      : `${formatCount(workflowCount, 'workflow')} ${verb} failing`;
  }
  return audienceCount === 0
    ? undefined
    : `${formatCount(audienceCount, 'audience')} stopped updating`;
}

export function describeSignedOut({ connection }: PlatformConnection, moments: Moments) {
  const signedOutAt = connection?.signedOutAt ?? null;
  return signedOutAt === null
    ? 'Signed out'
    : `Signed out on ${describeLongDay(signedOutAt, moments)}`;
}

export function describeAccountRow(account: PlatformConnection, moments: Moments) {
  const { connection, platform, state } = account;
  switch (state) {
    case 'not_set_up':
      return { note: notSetUp, isFailed: false };
    case 'not_connected':
      return { note: connectNotes[platform], isFailed: false };
    case 'signed_out':
      return {
        note: [describeSignedOut(account, moments), describeLoss(account)]
          .filter((part) => part !== undefined)
          .join('. '),
        isFailed: true,
      };
    case 'connected': {
      const endsAt = findSignInEnd(account, moments);
      const use =
        endsAt === null
          ? describeUse(account)
          : `Signs you out on ${describeLongDay(endsAt, moments)}`;
      return { note: `${connection?.accountName ?? ''}. ${use}`, isFailed: false };
    }
  }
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

export function findAccountNotice(
  account: PlatformConnection,
  moments: Moments,
  isForOne = false,
): AccountNotice | undefined {
  const { audienceCount, platform, state } = account;
  const label = platformLabels[platform];
  if (state === 'signed_out') {
    return {
      platform,
      tone: 'failed',
      title: `${label} signed you out`,
      text: describeStopped(account, moments, isForOne),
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

export function describeDisconnect({ audienceCount, platform, workflowCount }: PlatformConnection) {
  const label = platformLabels[platform];
  if (isForWorkflows(platform)) {
    const verb = workflowCount === 1 ? 'stops at its' : 'stop at their';
    return workflowCount === 0
      ? `No workflow uses ${label} now.`
      : `${formatCount(workflowCount, 'workflow')} ${verb} ${label} step until you connect it again.`;
  }
  if (audienceCount === 0) {
    return `No audience uses ${label} now.`;
  }
  const verb = audienceCount === 1 ? 'stops' : 'stop';
  const people = audienceCount === 1 ? 'it' : 'them';
  return `${formatCount(audienceCount, 'audience')} ${verb} updating. People already in ${people} stay there, and your ads keep running.`;
}
