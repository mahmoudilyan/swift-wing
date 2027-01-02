import {
  describeFailureNotice,
  describeMatched,
  describeStillThere,
  describeSyncFailure,
  describeTarget,
  minimumPeople,
  platformLabels,
} from '@swift-wing/shared';
import type {
  AdPlatform,
  AudienceDetail,
  AudienceMatch,
  AudienceSync,
  AudienceTarget,
  TargetState,
} from '@swift-wing/shared';
import { termsAddress } from '../connect/describe-choice.ts';
import { formatCount, formatNumber } from '../format-count.ts';

const failedStates: readonly TargetState[] = ['signed_out', 'disconnected', 'failed', 'no_answer'];
const unusableStates: readonly TargetState[] = ['signed_out', 'disconnected', 'sample_data'];

export function describeMatchTitle(targets: readonly AudienceTarget[]) {
  const leadCount = Math.max(0, ...targets.map((target) => target.leadCount));
  return `People matched, of ${formatCount(leadCount, 'lead')}`;
}

export function describeBar(target: AudienceTarget) {
  const { leadCount, matched, platform, state } = target;
  const share = matched === null || leadCount === 0 ? 0 : matched.count / leadCount;
  if (matched === null || failedStates.includes(state)) {
    return { value: describeTarget(target).words, share };
  }
  const minimum = minimumPeople[platform];
  const needs = minimum === null ? 'too small' : `needs ${minimum}`;
  const value = describeMatched(target);
  return { value: state === 'too_small' ? `${value}, ${needs}` : value, share };
}

export function describeWays({ email, name, phone }: AudienceMatch) {
  const ways = [
    ...(email ? ['email'] : []),
    ...(phone ? ['phone'] : []),
    ...(name ? ['name and company'] : []),
  ];
  const text = ways.join(', ');
  return `${text.slice(0, 1).toUpperCase()}${text.slice(1)}`;
}

export function describeMissingEmails({ targets, withoutEmailCount }: AudienceDetail) {
  const hasMeta = targets.some(({ isRemoved, platform }) => !isRemoved && platform === 'meta');
  if (!hasMeta || withoutEmailCount === 0) {
    return undefined;
  }
  const isOne = withoutEmailCount === 1;
  const count = formatNumber(withoutEmailCount);
  return {
    text: isOne
      ? "1 of these leads has no email, so Meta can't look for them."
      : `${count} of these leads have no email, so Meta can't look for them.`,
    action: isOne ? 'Find 1 email' : `Find ${count} emails`,
  };
}

export function findSyncState({ isPaused, list, targets }: AudienceDetail) {
  const isListGone = list === null || list.isDeleted;
  const kept = targets.filter(({ isRemoved }) => !isRemoved);
  return {
    canSync: !isPaused && !isListGone && kept.some(({ state }) => !unusableStates.includes(state)),
    isSyncing: kept.some(({ state }) => state === 'sending'),
  };
}

const requirementsAddress = 'https://support.google.com/adspolicy/answer/6299717';

export type TargetNotice = {
  id: string;
  isRemoved: boolean;
  title: string;
  text: string;
  link: { to: string; words: string } | undefined;
};

export function listFailureNotices(targets: readonly AudienceTarget[]): TargetNotice[] {
  return targets.flatMap((target) => {
    const { accountName, failure, id, isConnected, isRemoved, leavingCount, platform, state } =
      target;
    if (failure === null) {
      return [];
    }
    const links = {
      terms_not_accepted: { to: termsAddress, words: "Open Meta's terms" },
      not_eligible: { to: requirementsAddress, words: "Open Google's requirements" },
    } as const;
    return [
      {
        id,
        isRemoved,
        title: describeSyncFailure(platform, failure),
        text: [
          state === 'failed' &&
            describeFailureNotice({ accountName, failure, personName: null, platform }),
          describeStillThere(platform, leavingCount, { isConnected }),
        ]
          .filter(Boolean)
          .join(' '),
        link:
          failure === 'terms_not_accepted' || failure === 'not_eligible'
            ? links[failure]
            : undefined,
      },
    ];
  });
}

export function describeSyncNote({ added, platform, removed }: AudienceSync) {
  return `${platformLabels[platform]}, ${formatNumber(added)} added, ${formatNumber(removed)} removed`;
}

const outOfReach: readonly TargetState[] = ['signed_out', 'disconnected'];

function joinLabels(platforms: readonly AdPlatform[]) {
  return new Intl.ListFormat('en-GB').format(platforms.map((platform) => platformLabels[platform]));
}

export function describeDeletion(targets: readonly AudienceTarget[]) {
  const reached = targets.filter(({ state }) => !outOfReach.includes(state));
  const lost = targets.filter(({ state }) => outOfReach.includes(state));
  return [
    ...(reached.length === 0
      ? []
      : [
          `Swiftwing deletes it on ${joinLabels(reached.map(({ platform }) => platform))} too. Ads that use it stop finding people.`,
        ]),
    ...lost.map(({ platform, state }) => {
      const words = state === 'signed_out' ? 'signed out' : 'disconnected';
      return `${platformLabels[platform]} is ${words}, so its audience stays there.`;
    }),
  ];
}
