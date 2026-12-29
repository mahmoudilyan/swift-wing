import { formatCredits } from '@swift-wing/shared';
import type { AccountState, Platform, SignalActionType, SignalOptions } from '@swift-wing/shared';
import type { IconName, LogoName } from '@swift-wing/ui';
import { describeLongDay } from '../describe-time.ts';
import type { Moments } from '../describe-time.ts';

type Mark = { icon: IconName; logo?: never } | { logo: LogoName; icon?: never };

export type ActionState = {
  isUsable: boolean;
  note?: string | undefined;
  isFailed?: boolean;
  connect?: { platform: Platform; words: string };
  link?: { to: string; words: string };
};

export const actionMarks: Record<SignalActionType, Mark> = {
  find_email: { icon: 'mail' },
  find_phone: { icon: 'phone' },
  post_to_slack: { logo: 'slack' },
  send_to_hubspot: { logo: 'hubspot' },
  call_webhook: { icon: 'webhook' },
  add_to_audience: { icon: 'ads' },
  start_workflow: { icon: 'workflow' },
};

const notSetUp = 'Not set up on this server';

function describeLookup({ exact, priceMicros, setUp }: SignalOptions['find']['work_email']) {
  if (!setUp) {
    return { isUsable: false, note: notSetUp };
  }
  const price = formatCredits(priceMicros, 'most');
  return { isUsable: true, note: `${exact ? '' : 'Up to '}${price} a company` };
}

type Account = { name: string | null; since: string | null; state: AccountState };

function describeAccount(platform: Platform, account: Account, moments: Moments): ActionState {
  const { name, since, state } = account;
  switch (state) {
    case 'connected':
      return { isUsable: true, note: name ?? undefined };
    case 'signed_out':
      return {
        isUsable: false,
        isFailed: true,
        note: since === null ? 'Signed out' : `Signed out on ${describeLongDay(since, moments)}`,
        connect: { platform, words: 'Sign in again' },
      };
    case 'not_connected':
      return { isUsable: false, connect: { platform, words: 'Connect' } };
    case 'not_set_up':
      return { isUsable: false, note: notSetUp };
  }
}

function describeAudiences({ ads, audiences }: SignalOptions): ActionState {
  if (ads.state === 'not_set_up') {
    return { isUsable: false, note: notSetUp };
  }
  return audiences.length === 0
    ? {
        isUsable: false,
        note: 'There is no audience yet',
        link: { to: '/ads/new', words: 'New audience' },
      }
    : { isUsable: true };
}

function describeWorkflows({ workflows }: SignalOptions): ActionState {
  return workflows.length === 0
    ? {
        isUsable: false,
        note: 'None starts with a signal yet',
        link: { to: '/workflows/new', words: 'New workflow' },
      }
    : { isUsable: true };
}

const sendingActions: readonly SignalActionType[] = [
  'post_to_slack',
  'send_to_hubspot',
  'call_webhook',
  'add_to_audience',
];

function describeAction(
  type: SignalActionType,
  options: SignalOptions,
  moments: Moments,
): ActionState {
  const { accounts, find, webhooks } = options;
  switch (type) {
    case 'find_email':
      return describeLookup(find.work_email);
    case 'find_phone':
      return describeLookup(find.phone_number);
    case 'post_to_slack':
      return describeAccount('slack', accounts.slack, moments);
    case 'send_to_hubspot':
      return describeAccount('hubspot', accounts.hubspot, moments);
    case 'call_webhook':
      return webhooks.setUp ? { isUsable: true } : { isUsable: false, note: notSetUp };
    case 'add_to_audience':
      return describeAudiences(options);
    case 'start_workflow':
      return describeWorkflows(options);
  }
}

export function describeActionState(
  type: SignalActionType,
  options: SignalOptions,
  moments: Moments,
): ActionState {
  const state = describeAction(type, options, moments);
  return options.isSample && state.isUsable && sendingActions.includes(type)
    ? { isUsable: false, note: "Sample data can't be sent anywhere" }
    : state;
}
