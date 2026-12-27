import { platformLabels } from '@swift-wing/shared';
import type { AdPlatform, AudienceMatch, PlatformConnection } from '@swift-wing/shared';
import { connectNotes, describeSignedOut, notSetUp } from '../connect/describe-accounts.ts';
import type { Moments } from '../describe-time.ts';

type PlatformChoice = {
  account: PlatformConnection;
  isChosen: boolean;
  isKept: boolean;
  moments: Moments;
  needsDetails: boolean;
};

export function describeRemoval({ connection, platform, state }: PlatformConnection) {
  const label = platformLabels[platform];
  if (state === 'connected') {
    return `${label}'s audience is deleted when you save.`;
  }
  return state === 'signed_out' && connection !== null
    ? `${label} is signed out, so its audience stays there.`
    : `${label} is disconnected, so its audience stays there.`;
}

function describeAccount({ account, moments, needsDetails }: PlatformChoice) {
  const { connection, platform, state } = account;
  switch (state) {
    case 'not_set_up':
      return notSetUp;
    case 'signed_out':
      return describeSignedOut(account, moments);
    case 'not_connected':
      return connectNotes[platform];
    case 'connected': {
      const needs = platform !== 'linkedin' && needsDetails ? '. Needs an email or a phone' : '';
      return `${connection?.accountName ?? ''}${needs}`;
    }
  }
}

export function describePlatformChoice(choice: PlatformChoice) {
  const note = describeAccount(choice);
  return choice.isKept && !choice.isChosen ? `${note}. ${describeRemoval(choice.account)}` : note;
}

export function describeMatchLimits(platforms: readonly AdPlatform[], match: AudienceMatch) {
  const others = platforms
    .filter((platform) => platform !== 'linkedin')
    .map((platform) => platformLabels[platform]);
  return [
    ...(match.phone && platforms.includes('linkedin') ? ["LinkedIn can't match by phone."] : []),
    ...(match.name && others.length > 0
      ? [`${others.join(' and ')} can't match by name and company.`]
      : []),
  ];
}

export function describeList(leadCount: number, leads: string) {
  return leadCount === 0
    ? '0 leads. People join as they are added to this list.'
    : `${leads}. People join and leave the audience as this list changes.`;
}
