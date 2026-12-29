import { findTechnology } from './technology-catalog.ts';
import type {
  SignalActionType,
  SignalFacts,
  SignalHoldReason,
  SignalKind,
  SignalOutcome,
  SignalResult,
  SignalSettings,
  SignalSource,
} from './tracked-signal.ts';
import { describeFailure } from './workflow-failures.ts';
import type { FailedStep } from './workflow-failures.ts';

type Facts<Kind extends SignalKind> = Extract<SignalFacts, { kind: Kind }>;
type Settings<Kind extends SignalKind> = Extract<SignalSettings, { kind: Kind }>;
type FailedOutcome = Extract<SignalOutcome, { state: 'failed' }>;

export type SignalNames = {
  sites: readonly { id: string; domain: string }[];
  lists: readonly { id: string; name: string }[];
};

export const signalKindLabels: Record<SignalKind, string> = {
  page_viewed: 'Visits a page',
  form_sent: 'Sends a form',
  technology_changed: 'Starts or stops using a tool',
};

export const signalSourceLabels: Record<SignalSource, string> = {
  script: 'Script on your site',
  form: 'Form on your site',
  link: 'Link you sent',
  website_check: 'Check of their website',
};

const changeWords = { started: 'Started using', stopped: 'Stopped using' } as const;
const watchedChanges = { started: 'started', stopped: 'stopped', any: 'started or stopped' };

function keepDirection(text: string) {
  return /[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(text) ? `\u2068${text}\u2069` : text;
}

function lowerFirst(text: string) {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

function joinWithOr(texts: readonly string[]) {
  return texts.length < 2
    ? texts.join('')
    : `${texts.slice(0, -1).join(', ')} or ${texts.at(-1) ?? ''}`;
}

function describeTimes(times: number, withinDays: number) {
  if (times < 2) {
    return '';
  }
  const count = times === 2 ? 'twice' : `${String(times)} times`;
  return `, ${count} in ${withinDays === 1 ? '1 day' : `${String(withinDays)} days`}`;
}

function nameTechnology(slug: string) {
  return findTechnology(slug)?.name ?? slug;
}

function namePage({ path, title }: Pick<Facts<'page_viewed'>, 'path' | 'title'>) {
  const ownTitle = title.split(/\s[|–—-]\s/)[0]?.trim();
  if (ownTitle) {
    return keepDirection(ownTitle);
  }
  return path === '/' || path === '' ? 'the home page' : keepDirection(path);
}

function describeOtherPages(pages = 1) {
  if (pages < 2) {
    return '';
  }
  return pages === 2 ? ' and 1 more page' : ` and ${String(pages - 1)} more pages`;
}

export function describeHit(facts: SignalFacts) {
  switch (facts.kind) {
    case 'page_viewed':
      return `Viewed ${namePage(facts)}${describeOtherPages(facts.pages)}${describeTimes(facts.times, facts.withinDays)}`;
    case 'form_sent':
      return `Sent a form on ${namePage({ path: facts.path, title: '' })}`;
    case 'technology_changed':
      return `${changeWords[facts.change]} ${nameTechnology(facts.technology)}`;
  }
}

const runningWords: Record<SignalActionType, string> = {
  find_email: 'Finding a work email',
  find_phone: 'Finding a phone',
  post_to_slack: 'Posting to Slack',
  send_to_hubspot: 'Sending to HubSpot',
  call_webhook: 'Calling your webhook',
  add_to_audience: 'Adding to the ad audience',
  start_workflow: 'Going through the workflow',
};

const resultWords: Record<SignalResult, string> = {
  email_found: 'Found a work email',
  had_email: 'Already had a work email',
  no_email: 'No work email found',
  phone_found: 'Found a phone',
  had_phone: 'Already had a phone',
  no_phone: 'No phone found',
  posted_to_slack: 'Posted to Slack',
  sent_to_hubspot: 'Sent to HubSpot',
  webhook_called: 'Called your webhook',
  added_to_audience: 'Added to the ad audience',
};

const failedWords: Record<SignalActionType, { step?: FailedStep; words: string }> = {
  find_email: { step: { type: 'find' }, words: 'Email not looked up' },
  find_phone: { step: { type: 'find' }, words: 'Phone not looked up' },
  post_to_slack: { step: { type: 'post_to_slack' }, words: 'Not posted' },
  send_to_hubspot: { step: { type: 'send_to_hubspot' }, words: 'Not sent' },
  call_webhook: { step: { type: 'call_webhook' }, words: 'Not delivered' },
  add_to_audience: { step: { type: 'add_to_audience' }, words: 'Not added to the ad audience' },
  start_workflow: { words: 'A step failed' },
};

const holdWords: Record<SignalHoldReason, string> = {
  resting: 'Held back, acted on not long ago',
  daily_limit: 'Held back, daily limit reached',
  do_not_contact: 'Held back, do not contact',
  own_company: 'Held back, your own company',
  left_out: 'Held back, in a list you leave out',
  list_full: 'Held back, the list is full',
};

function describeResults(results: readonly SignalResult[]) {
  const [first, ...rest] = results.map((result) => resultWords[result]);
  return first === undefined
    ? 'Went through the workflow'
    : [first, ...rest.map((words) => lowerFirst(words))].join(', ');
}

function describeFailed({ action, code, detail }: FailedOutcome) {
  const { step, words } = failedWords[action ?? 'start_workflow'];
  if (code === null) {
    return words;
  }
  const { short } = describeFailure({ code, detail, step });
  return `${words}, ${short.startsWith('The ') ? lowerFirst(short) : short}`;
}

export function describeOutcome(outcome: SignalOutcome) {
  switch (outcome.state) {
    case 'running':
      return outcome.action === null ? 'On its way' : runningWords[outcome.action];
    case 'done':
      return describeResults(outcome.results);
    case 'failed':
      return describeFailed(outcome);
    case 'held':
      return holdWords[outcome.reason];
    case 'watching':
      return 'Nothing, only watching';
    case 'wrong':
      return 'Marked as wrong';
  }
}

function nameSite({ siteId }: { siteId: string }, { sites }: SignalNames) {
  return sites.find(({ id }) => id === siteId)?.domain ?? 'A deleted website';
}

function describePages(settings: Settings<'page_viewed'>, names: SignalNames) {
  const { pathContains, times, withinDays } = settings;
  const pages =
    pathContains === '' ? 'any page' : `pages with ${keepDirection(pathContains)} in the address`;
  return `${nameSite(settings, names)}, ${pages}${describeTimes(times, withinDays)}`;
}

function describeForms(settings: Settings<'form_sent'>, names: SignalNames) {
  const { pathContains } = settings;
  const pages =
    pathContains === '' ? '' : ` on pages with ${keepDirection(pathContains)} in the address`;
  return `${nameSite(settings, names)}, any form${pages}`;
}

function describeTools(settings: Settings<'technology_changed'>, { lists }: SignalNames) {
  const tools = joinWithOr(settings.technologies.map(nameTechnology));
  const list = lists.find(({ id }) => id === settings.sheetId)?.name;
  const place = list === undefined ? 'A deleted list' : keepDirection(list);
  return `${place}, ${tools} ${watchedChanges[settings.change]}`;
}

export function describeWatch(settings: SignalSettings, names: SignalNames) {
  switch (settings.kind) {
    case 'page_viewed':
      return describePages(settings, names);
    case 'form_sent':
      return describeForms(settings, names);
    case 'technology_changed':
      return describeTools(settings, names);
  }
}
