import { findHubspotObstacle } from '@swift-wing/shared';
import type {
  HubspotAccount,
  HubspotObstacle,
  SignalOptions,
  TrackedSignal,
} from '@swift-wing/shared';
import { describeLongDay } from '../describe-time.ts';
import type { Moments } from '../describe-time.ts';
import { formatCount, formatNumber } from '../format-count.ts';

type Account = SignalOptions['accounts']['hubspot'];
export type CustomerChoice = {
  canChoose: boolean;
  note: string;
  isFailed: boolean;
  connect: string | undefined;
};

const waiting = 'Signals that leave out customers wait until';
const customerWords =
  "A person or a company with the lifecycle stage Customer. While HubSpot doesn't answer, a signal waits.";

function describeSignOut(since: string | null, moments: Moments) {
  return since === null
    ? 'HubSpot signed you out.'
    : `HubSpot signed you out on ${describeLongDay(since, moments)}.`;
}

function canBeAsked({ readsCompanies, state }: HubspotAccount) {
  return readsCompanies && (state === 'connected' || state === 'signed_out');
}

export function describeCustomerChoice(account: Account, moments: Moments): CustomerChoice {
  const obstacle = findHubspotObstacle(account);
  const choice = { canChoose: canBeAsked(account), isFailed: false };
  switch (obstacle) {
    case null:
      return { ...choice, note: customerWords, connect: undefined };
    case 'needs_sign_in':
      return {
        ...choice,
        note: `Swiftwing may not read companies in your HubSpot yet. An admin has to sign in once more. ${waiting} then.`,
        connect: 'Sign in once more',
      };
    case 'signed_out':
      return {
        ...choice,
        isFailed: true,
        note: `${describeSignOut(account.since, moments)} ${waiting} you sign in again.`,
        connect: 'Sign in again',
      };
    case 'not_connected':
      return { ...choice, note: "HubSpot isn't connected.", connect: 'Connect' };
    case 'not_set_up':
      return { ...choice, note: "HubSpot isn't set up on this server.", connect: undefined };
  }
}

const obstacleTitles: Record<HubspotObstacle, string> = {
  not_set_up: "HubSpot isn't set up on this server",
  not_connected: "HubSpot isn't connected",
  signed_out: 'HubSpot signed you out',
  needs_sign_in: 'An admin has to sign in to HubSpot once more',
};

const obstacleWords: Record<HubspotObstacle, string> = {
  not_set_up: "Waits, HubSpot isn't set up",
  not_connected: "Waits, HubSpot isn't connected",
  signed_out: 'Waits, HubSpot signed out',
  needs_sign_in: 'Waits for a new HubSpot sign-in',
};

export function describeObstacle(obstacle: HubspotObstacle) {
  return obstacleWords[obstacle];
}

const wayOut: Record<HubspotObstacle, { words: string; to: string } | undefined> = {
  not_set_up: undefined,
  not_connected: { words: 'Connect HubSpot', to: '/settings/integrations' },
  signed_out: { words: 'Sign in again', to: '/settings/integrations/hubspot' },
  needs_sign_in: { words: 'Sign in once more', to: '/settings/integrations/hubspot' },
};

function describeWaitingCount(count: number) {
  if (count === 0) {
    return 'What comes in now waits until then.';
  }
  return count === 1
    ? '1 company or person waits, and goes on by itself after that.'
    : `${formatNumber(count)} companies and people wait, and go on by themselves after that.`;
}

function describeSilence(signals: readonly TrackedSignal[]) {
  const total = signals.reduce(
    (sum, { check }) => sum + (check.state === 'hubspot_silent' ? check.waiting : 0),
    0,
  );
  if (total === 0) {
    return undefined;
  }
  const isOne = total === 1;
  const who = isOne
    ? '1 company or person has waited for over an hour.'
    : `${formatNumber(total)} companies and people wait, some for over an hour.`;
  return {
    title: "HubSpot doesn't say who is a customer",
    text: `${who} Swiftwing keeps asking. If this goes on, an admin can disconnect HubSpot and connect it again. Or turn off "Customers in HubSpot" in the signal, and ${isOne ? 'it goes' : 'they go'} on without an answer.`,
    wayOut: { words: 'See HubSpot', to: '/settings/integrations/hubspot' },
  };
}

export function describeWaitingSignals(signals: readonly TrackedSignal[]) {
  const checks = signals.flatMap(({ check }) =>
    check.state === 'hubspot_not_ready' ? [check] : [],
  );
  const [first] = checks;
  if (first === undefined) {
    return describeSilence(signals);
  }
  const { obstacle } = first;
  const waiting = checks.reduce((total, check) => total + check.waiting, 0);
  const verb = checks.length === 1 ? 'leaves out customers and does' : 'leave out customers and do';
  return {
    title: obstacleTitles[obstacle],
    text: `${formatCount(checks.length, 'signal')} ${verb} nothing without HubSpot. ${describeWaitingCount(waiting)}`,
    wayOut: wayOut[obstacle],
  };
}
