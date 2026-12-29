import { platformLabels } from '@swift-wing/shared';
import type { PlatformConnection } from '@swift-wing/shared';
import { describeConnect } from '../connect/connect-names.ts';
import { findAccountNotice } from '../connect/describe-accounts.ts';
import type { AccountNotice } from '../connect/describe-accounts.ts';
import type { Moments } from '../describe-time.ts';
import { pickUses } from './describe-integrations.ts';
import type { LoadedIntegrations } from './describe-integrations.ts';
import { countUses } from './integration-uses.ts';

const verbs: Partial<Record<PlatformConnection['platform'], string>> = {
  hubspot: "can't use it",
  slack: "can't post",
  calendly: "can't hear of meetings",
};

function rank({ tone }: AccountNotice) {
  return tone === 'failed' ? 0 : 1;
}

function fillInText(notice: AccountNotice, { uses }: LoadedIntegrations): AccountNotice {
  const verb = verbs[notice.platform];
  const own = pickUses(uses, notice.platform);
  return verb === undefined || own.length === 0 || notice.tone !== 'failed'
    ? notice
    : { ...notice, text: `${countUses(own)} ${verb} until you do.` };
}

function findLostNotice(
  { platform, state }: PlatformConnection,
  { uses }: LoadedIntegrations,
): AccountNotice | undefined {
  return state === 'not_connected' && pickUses(uses, platform).length > 0
    ? {
        platform,
        tone: 'failed',
        title: `${platformLabels[platform]} is disconnected`,
        text: undefined,
        action: describeConnect(platform),
      }
    : undefined;
}

export function findWorstNotice(loaded: LoadedIntegrations, moments: Moments) {
  const [worst] = loaded.accounts
    .flatMap(
      (account) => findAccountNotice(account, moments) ?? findLostNotice(account, loaded) ?? [],
    )
    .toSorted((left, right) => rank(left) - rank(right));
  return worst === undefined ? undefined : fillInText(worst, loaded);
}

export function describeReturn(
  loaded: LoadedIntegrations,
  platform: PlatformConnection['platform'],
) {
  const own = pickUses(loaded.uses, platform);
  if (verbs[platform] === undefined || own.length === 0) {
    return undefined;
  }
  const words = `${countUses(own)} can use it now.`;
  return platform === 'calendly'
    ? words
    : `${words} A lead that stopped there can be sent again from its workflow.`;
}
