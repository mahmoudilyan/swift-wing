import { platformLabels } from '@swift-wing/shared';
import type { AdPlatform, SignInAccounts } from '@swift-wing/shared';
import type { OptionListOption } from '@swift-wing/ui';
import { formatCount } from '../format-count.ts';

type AdAccount = SignInAccounts['accounts'][number];

const unusableWords: Record<NonNullable<AdAccount['unusable']>, string> = {
  view_only: 'View only',
  closed: 'Closed',
  test: 'Test account',
  manager: 'Manager account',
  terms_not_accepted: "Accept Meta's Custom Audience terms first",
};

export const termsAddress = 'https://business.facebook.com/ads/manage/customaudiences/tos/';

function describeCurrency(code: string) {
  const format = (currencyDisplay: 'code' | 'name') =>
    new Intl.NumberFormat('en-US', { style: 'currency', currency: code, currencyDisplay })
      .formatToParts(2)
      .find(({ type }) => type === 'currency')?.value ?? code;
  try {
    const name = format('name');
    return name === format('code') ? code : name;
  } catch {
    return code;
  }
}

export function describeAccounts(accounts: readonly AdAccount[]): OptionListOption[] {
  return accounts.map(({ currency, id, name, unusable }) => {
    const billing = `${id}, billed in ${describeCurrency(currency)}`;
    return {
      value: id,
      name,
      note: unusable === null ? billing : `${billing}. ${unusableWords[unusable]}`,
      disabled: unusable !== null,
    };
  });
}

export function findFirstUsable(accounts: readonly AdAccount[]) {
  return accounts.find(({ unusable }) => unusable === null)?.id ?? null;
}

export function describePowers(platform: AdPlatform) {
  return {
    can: [
      'See your audiences and how many people matched',
      'Make audiences, and add or remove people in them',
    ],
    cannot:
      platform === 'linkedin'
        ? "It can't make ads or spend your budget"
        : 'Swiftwing never makes ads or spends your budget',
  };
}

export function describeLostAccount({ accounts, replacesAccount }: SignInAccounts) {
  const isLost =
    replacesAccount !== null &&
    !accounts.some(({ id, unusable }) => id === replacesAccount.id && unusable === null);
  return isLost
    ? `This person can't open ${replacesAccount.name}. Choose another account, or cancel and sign in as somebody who can.`
    : undefined;
}

export function describeReplacing({ replacesAccount }: SignInAccounts, chosen: string | null) {
  if (chosen === null || replacesAccount === null || replacesAccount.id === chosen) {
    return undefined;
  }
  const { audienceCount } = replacesAccount;
  const old =
    audienceCount === 1 ? 'The old one stays where it is.' : 'The old ones stay where they are.';
  return audienceCount === 0
    ? undefined
    : `${formatCount(audienceCount, 'audience')} will be made again in this account. ${old}`;
}

export function describeNoAccounts(platform: AdPlatform) {
  return `This person has no ${platformLabels[platform]} ad accounts they can manage.`;
}
