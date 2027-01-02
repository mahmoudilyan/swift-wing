import { adsManagers, platformLabels } from '@swift-wing/shared';
import type { AdPlatform, SignInAccounts } from '@swift-wing/shared';
import type { OptionListOption } from '@swift-wing/ui';
import { formatCount, formatNumber } from '../format-count.ts';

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

export function findFirstChoice({ accounts, replacesAccount }: SignInAccounts) {
  const usable = accounts.filter(({ unusable }) => unusable === null);
  const earlier = usable.find(({ id }) => id === replacesAccount?.id);
  return (earlier ?? usable[0])?.id ?? null;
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

function describeStaying(
  platform: AdPlatform,
  {
    audienceCount,
    leavingCount,
    name,
    stayingCount,
  }: NonNullable<SignInAccounts['replacesAccount']>,
) {
  if (stayingCount === 0) {
    return [];
  }
  const [ones, stay, them] = stayingCount === 1 ? ['one', 'stays', 'it'] : ['ones', 'stay', 'them'];
  const old =
    stayingCount === audienceCount ? `The old ${ones}` : formatCount(stayingCount, 'audience');
  const people = leavingCount === 1 ? 'person' : 'people';
  return [
    `${old} ${stay} in ${name}, and Swiftwing can't take anybody out of ${them} any more.`,
    `Delete ${them} in ${adsManagers[platform]}.`,
    ...(leavingCount === 0
      ? []
      : [
          `${formatNumber(leavingCount)} ${people} in ${them} may no longer be there, so do this soon.`,
        ]),
  ];
}

export function describeReplacing(
  { platform, replacesAccount }: SignInAccounts,
  chosen: string | null,
) {
  if (chosen === null || replacesAccount === null || replacesAccount.id === chosen) {
    return undefined;
  }
  const { audienceCount } = replacesAccount;
  const words = [
    ...(audienceCount === 0
      ? []
      : [`${formatCount(audienceCount, 'audience')} will be made again in this account.`]),
    ...describeStaying(platform, replacesAccount),
  ];
  return words.length === 0 ? undefined : words.join(' ');
}

export function describeNoAccounts(platform: AdPlatform) {
  return `This person has no ${platformLabels[platform]} ad accounts they can manage.`;
}
