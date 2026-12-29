import {
  canBeWatched,
  describeHit,
  describeOutcome,
  formatCredits,
  maximumWatchedCompanies,
  signalKinds,
  signalKindLabels,
  signalPriceMicros,
  signalSourceLabels,
  toMicros,
} from '@swift-wing/shared';
import type {
  ListedCompanies,
  SignalAction,
  SignalActionType,
  SignalCheck,
  SignalHit,
  SignalKind,
  SignalOutcome,
  SignalStep,
  TrackedSignal,
} from '@swift-wing/shared';
import type { BadgeStatus, IconName } from '@swift-wing/ui';
import { describeAge, describeMoment, describeShortDay } from '../describe-time.ts';
import type { Moments } from '../describe-time.ts';
import { formatNumber } from '../format-count.ts';
import { describeObstacle } from './describe-customers.ts';

export type StatusWords = { status: BadgeStatus; words: string };
export type Fix = { words: string; to: string };

const minuteMs = 60_000;
const hourMs = 60 * minuteMs;

export function lowerFirst(text: string) {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

export function describeWhen(at: string, moments: Moments) {
  const age = moments.now.getTime() - Date.parse(at);
  if (age < minuteMs) {
    return 'Just now';
  }
  return age < hourMs
    ? `${String(Math.floor(age / minuteMs))} min ago`
    : describeMoment(at, moments);
}

const outcomeStatuses: Record<Exclude<SignalOutcome['state'], 'running'>, BadgeStatus> = {
  done: 'done',
  failed: 'failed',
  held: 'held',
  watching: 'none',
  wrong: 'none',
};

function findStatus(outcome: SignalOutcome): BadgeStatus {
  if (outcome.state === 'held' && outcome.reason === 'waiting_for_hubspot') {
    return 'queued';
  }
  if (outcome.state === 'running') {
    return outcome.action === null ? 'queued' : 'running';
  }
  return outcomeStatuses[outcome.state];
}

const accountPlaces: Partial<Record<SignalActionType, string>> = {
  post_to_slack: '/settings/integrations/slack',
  send_to_hubspot: '/settings/integrations/hubspot',
  add_to_audience: '/settings/integrations',
};

type Failure = Pick<Extract<SignalOutcome, { state: 'failed' }>, 'action' | 'code'>;

export function findFix({ action, code }: Failure): Fix | null {
  const place = action === null ? undefined : accountPlaces[action];
  if (place === undefined) {
    return null;
  }
  if (code === 'signed_out') {
    return { words: 'Sign in again', to: place };
  }
  return code === 'not_connected' ? { words: 'Connect', to: '/settings/integrations' } : null;
}

export function nameLead({ company, person }: Pick<SignalHit, 'company' | 'person'>) {
  if (company === null) {
    return person?.name ?? person?.email ?? '';
  }
  return company.name === '' ? company.domain : company.name;
}

export function describeRow(hit: SignalHit, moments: Moments) {
  const { facts, happenedAt, isNew, outcome, source } = hit;
  return {
    at: happenedAt,
    time: describeWhen(happenedAt, moments),
    company: nameLead(hit),
    event: describeHit(facts),
    source: signalSourceLabels[source],
    status: findStatus(outcome),
    words: describeOutcome(outcome),
    fix: outcome.state === 'failed' ? findFix(outcome) : null,
    isNew,
    isWrong: outcome.state === 'wrong',
  };
}

const actionWords: Record<SignalActionType, string> = {
  find_email: 'Find work email',
  find_phone: 'Find phone',
  post_to_slack: 'Post to Slack',
  send_to_hubspot: 'Send to HubSpot',
  call_webhook: 'Call a webhook',
  add_to_audience: 'Add to an ad audience',
  start_workflow: 'Start a workflow',
};

export function nameAction(type: SignalActionType) {
  return actionWords[type];
}

export function describeActions(actions: readonly SignalAction[]) {
  const [first, ...rest] = actions.map(({ type }) => actionWords[type]);
  return first === undefined
    ? 'Nothing, only watch'
    : [first, ...rest.map((words) => lowerFirst(words))].join(', ');
}

type Check<State extends SignalCheck['state']> = Extract<SignalCheck, { state: State }>;

function describeFailing({ action, code, count, detail }: Check<'failing'>): StatusWords {
  const words = describeOutcome({ state: 'failed', action, code, detail, results: [] });
  return { status: 'failed', words: count < 2 ? words : `${words}, ${String(count)} times` };
}

function describeOff({ since }: Check<'off'>, moments: Moments): StatusWords {
  return {
    status: 'paused',
    words: since === null ? 'Off' : `Off since ${describeShortDay(since, moments)}`,
  };
}

export function describeSince(at: string, moments: Moments) {
  const words = describeMoment(at, moments);
  return /^\d/.test(words) ? words : lowerFirst(words);
}

function describeWatching({ checkedAt }: Check<'watching'>, moments: Moments): StatusWords {
  return checkedAt === null
    ? { status: 'queued', words: 'Waits for the first check' }
    : { status: 'done', words: describeMoment(checkedAt, moments) };
}

type Stopped = Check<'site_deleted' | 'list_deleted' | 'limit_reached' | 'no_credits'>;

function describeStop(check: Stopped): StatusWords {
  switch (check.state) {
    case 'site_deleted':
      return { status: 'failed', words: 'The website was deleted' };
    case 'list_deleted':
      return { status: 'failed', words: 'The list was deleted' };
    case 'limit_reached':
      return { status: 'capped', words: `Stopped at ${formatCredits(toMicros(check.credits))}` };
    case 'no_credits':
      return { status: 'capped', words: 'Stopped, no credits left' };
  }
}

type AccountCheck = Check<
  | 'account_missing'
  | 'account_signed_out'
  | 'account_refused'
  | 'hubspot_not_ready'
  | 'hubspot_silent'
>;

function describeAccount(check: Stopped | AccountCheck, moments: Moments): StatusWords {
  switch (check.state) {
    case 'account_missing':
      return { status: 'failed', words: 'Calendly is not connected' };
    case 'account_signed_out':
      return {
        status: 'failed',
        words: `Calendly signed out on ${describeShortDay(check.since, moments)}`,
      };
    case 'account_refused':
      return { status: 'failed', words: 'Calendly sends no messages' };
    case 'hubspot_not_ready':
      return { status: 'failed', words: describeObstacle(check.obstacle) };
    case 'hubspot_silent':
      return { status: 'failed', words: "Waits, HubSpot doesn't answer" };
    default:
      return describeStop(check);
  }
}

export function describeCheck(check: SignalCheck, moments: Moments): StatusWords {
  switch (check.state) {
    case 'off':
      return describeOff(check, moments);
    case 'failing':
      return describeFailing(check);
    case 'waiting_for_script':
      return { status: 'queued', words: 'Waits for the website script' };
    case 'silent':
      return {
        status: 'failed',
        words: `No visit since ${describeSince(check.lastVisitAt, moments)}`,
      };
    case 'live':
      return {
        status: 'done',
        words: `Live, ${lowerFirst(describeAge(check.lastVisitAt, moments))}`,
      };
    case 'checking':
      return {
        status: 'running',
        words: `Checking ${check.done.toLocaleString('en-US')} of ${check.total.toLocaleString('en-US')}`,
      };
    case 'checked':
      return { status: 'done', words: describeMoment(check.at, moments) };
    case 'watching':
      return describeWatching(check, moments);
    default:
      return describeAccount(check, moments);
  }
}

export function describeThen({
  actions,
  isDetached,
}: Pick<TrackedSignal, 'actions' | 'isDetached'>) {
  return isDetached ? 'Edited as a workflow' : describeActions(actions);
}

export function describeStep(step: SignalStep): StatusWords {
  const { action, code, detail, result, state, workflow } = step;
  if (state === 'failed') {
    const words = describeOutcome({ state, action, code, detail, results: [] });
    return { status: 'failed', words };
  }
  if (state === 'running') {
    const words =
      action === null
        ? `Going through ${workflow.name}`
        : describeOutcome({ state, action, results: [] });
    return { status: 'running', words };
  }
  return {
    status: result === 'no_email' || result === 'no_phone' ? 'none' : 'done',
    words:
      result === null
        ? `Went through ${workflow.name}`
        : describeOutcome({ state, results: [result] }),
  };
}

type KindSlug = 'page' | 'form' | 'tool' | 'job' | 'funding' | 'meeting';

export const signalKindPlaces: Record<
  SignalKind,
  {
    slug: KindSlug;
    icon: IconName;
    title: string;
    note: string;
    unit?: string;
    listUse: string;
    fromNow: string;
  }
> = {
  page_viewed: {
    slug: 'page',
    icon: 'website',
    title: signalKindLabels.page_viewed,
    note: 'Pricing, a product, or any page you pick',
    listUse: 'Companies that visit your website are added to a list.',
    fromNow: 'It counts from now. Past visits stay as they are.',
  },
  form_sent: {
    slug: 'form',
    icon: 'form',
    title: signalKindLabels.form_sent,
    note: 'Names the person, by the email they type',
    listUse: 'Companies that send you a form are added to a list.',
    fromNow: 'It counts from now. Forms sent before stay as they are.',
  },
  technology_changed: {
    slug: 'tool',
    icon: 'tool',
    title: signalKindLabels.technology_changed,
    note: 'Such as a rival, or one you work with',
    listUse: 'Swiftwing checks the websites of the companies in a list.',
    fromNow: 'It counts from now. The first check of a website is only the start to compare with.',
  },
  job_posted: {
    slug: 'job',
    icon: 'hiring',
    title: signalKindLabels.job_posted,
    note: 'From job posts, by title or by words',
    unit: 'job post',
    listUse: 'Swiftwing looks for job posts from the companies in a list.',
    fromNow: 'It counts from now. Earlier job posts stay as they are.',
  },
  funding_raised: {
    slug: 'funding',
    icon: 'credits',
    title: signalKindLabels.funding_raised,
    note: 'Any round, or from an amount up',
    unit: 'round',
    listUse: 'Swiftwing looks for new rounds of the companies in a list.',
    fromNow: 'It counts from now. Each company is checked once a week.',
  },
  meeting: {
    slug: 'meeting',
    icon: 'talk',
    title: signalKindLabels.meeting,
    note: 'In your Calendly account',
    listUse: 'People who book or cancel a meeting are added to a list.',
    fromNow: 'It counts from now. Earlier bookings and cancellations stay as they are.',
  },
};

export function findKind(slug: string | undefined): SignalKind | undefined {
  return signalKinds.find((kind) => signalKindPlaces[kind].slug === slug);
}

function countHaving(count: number) {
  return `${formatNumber(count)} ${count === 1 ? 'company has' : 'companies have'}`;
}

function describeWatched({ watched, overLimit }: ReturnType<typeof canBeWatched>) {
  if (watched === 0) {
    return 'No company in this list can be watched.';
  }
  if (overLimit > 0) {
    return `The first ${formatNumber(watched)} companies are watched. ${formatNumber(overLimit)} more are not, because one signal watches at most ${formatNumber(maximumWatchedCompanies)}.`;
  }
  return watched === 1
    ? '1 company is watched.'
    : `${formatNumber(watched)} companies are watched.`;
}

export function describeWatchedList(kind: SignalKind, list: ListedCompanies) {
  if (signalPriceMicros[kind] === 0) {
    return `${countHaving(list.companyCount)} a website to check`;
  }
  const { withoutWebsite } = list;
  const missing =
    withoutWebsite === 0
      ? ''
      : ` ${countHaving(withoutWebsite)} no website address and ${withoutWebsite === 1 ? 'is' : 'are'} not watched.`;
  return `${describeWatched(canBeWatched(list))}${missing}`;
}

export function describePrice(kind: SignalKind) {
  const { unit = 'signal' } = signalKindPlaces[kind];
  const priceMicros = signalPriceMicros[kind];
  return priceMicros === 0 ? 'No credits' : `${formatCredits(priceMicros)} a ${unit}`;
}

export function describeUsual(minutes: number) {
  if (minutes < 60) {
    return `every ${minutes < 2 ? 'minute' : `${String(minutes)} minutes`}`;
  }
  const hours = Math.round(minutes / 60);
  return `every ${hours < 2 ? 'hour' : `${String(hours)} hours`}`;
}
