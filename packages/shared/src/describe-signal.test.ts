import { expect, test } from 'vitest';
import { describeHit, describeOutcome, describeWatch } from './describe-signal.ts';
import type { SignalFacts, SignalOutcome, SignalSettings } from './tracked-signal.ts';

const page = {
  kind: 'page_viewed',
  path: '/pricing',
  title: '',
  times: 1,
  withinDays: 7,
} as const;

const job = {
  kind: 'job_posted',
  title: 'Plant Manager',
  place: 'Riyadh',
  link: 'https://jobs.example/1',
  publishedOn: '2026-12-28',
} as const;
const round = {
  kind: 'funding_raised',
  round: 'Series B',
  amount: 40_000_000,
  announcedOn: '2026-12-20',
  investors: [],
  link: null,
} satisfies SignalFacts;
const meeting = {
  kind: 'meeting',
  change: 'booked',
  meetingType: 'Intro call',
  startsAt: '2026-12-29T09:00:00.000Z',
} as const;

test.each<[SignalFacts, string]>([
  [page, 'Viewed /pricing'],
  [{ ...page, title: 'Pricing | Acme', times: 3 }, 'Viewed Pricing, 3 times in 7 days'],
  [{ ...page, title: 'Pricing', pages: 1 }, 'Viewed Pricing'],
  [{ ...page, times: 2, pages: 2 }, 'Viewed /pricing and 1 more page, twice in 7 days'],
  [{ ...page, times: 5, pages: 3 }, 'Viewed /pricing and 2 more pages, 5 times in 7 days'],
  [{ ...page, path: '/', times: 2, withinDays: 1 }, 'Viewed the home page, twice in 1 day'],
  [{ ...page, title: 'الأسعار - متجر' }, 'Viewed \u2068الأسعار\u2069'],
  [{ kind: 'form_sent', path: '/contact' }, 'Sent a form on /contact'],
  [{ kind: 'technology_changed', technology: 'salla', change: 'started' }, 'Started using Salla'],
  [{ kind: 'technology_changed', technology: 'gone', change: 'stopped' }, 'Stopped using gone'],
  [job, 'Posted a job, Plant Manager in Riyadh'],
  [{ ...job, place: 'Remote' }, 'Posted a job, Plant Manager, remote'],
  [{ ...job, place: '', title: 'مدير مصنع' }, 'Posted a job, \u2068مدير مصنع\u2069'],
  [round, 'Raised $40 million, Series B'],
  [{ ...round, amount: 1_250_000 }, 'Raised $1.3 million, Series B'],
  [{ ...round, amount: null }, 'Raised money, Series B'],
  [{ ...round, round: '' }, 'Raised $40 million'],
  [meeting, 'Booked a meeting, Intro call'],
  [{ ...meeting, change: 'cancelled' }, 'Cancelled a meeting, Intro call'],
  [{ ...meeting, meetingType: '' }, 'Booked a meeting'],
])('says what happened in %j', (facts, words) => {
  expect(describeHit(facts)).toBe(words);
});

const failed = { state: 'failed' as const, results: [], detail: null };

test.each<[SignalOutcome, string]>([
  [{ state: 'running', action: null, results: [] }, 'On its way'],
  [{ state: 'running', action: 'find_email', results: [] }, 'Finding a work email'],
  [
    { state: 'done', results: ['email_found', 'posted_to_slack'] },
    'Found a work email, posted to Slack',
  ],
  [{ state: 'done', results: ['no_email'] }, 'No work email found'],
  [{ state: 'done', results: [] }, 'Went through the workflow'],
  [
    { state: 'done', results: ['had_email', 'phone_found'] },
    'Already had a work email, found a phone',
  ],
  [{ state: 'done', results: ['had_phone'] }, 'Already had a phone'],
  [{ ...failed, action: 'post_to_slack', code: 'signed_out' }, 'Not posted, Slack signed out'],
  [
    { ...failed, action: 'find_email', code: 'lookup_failed' },
    'Email not looked up, lookup failed',
  ],
  [
    { ...failed, action: 'call_webhook', code: 'address_refused' },
    'Not delivered, webhook refused',
  ],
  [{ ...failed, action: 'send_to_hubspot', code: null }, 'Not sent'],
  [{ state: 'running', action: 'start_workflow', results: [] }, 'Going through the workflow'],
  [
    { ...failed, action: 'start_workflow', code: 'no_answer' },
    "A step failed, the service didn't answer",
  ],
  [{ ...failed, action: null, code: 'list_full' }, 'A step failed, the list is full'],
  [{ state: 'held', reason: 'resting' }, 'Held back, acted on not long ago'],
  [{ state: 'held', reason: 'daily_limit' }, 'Held back, daily limit reached'],
  [{ state: 'held', reason: 'do_not_contact' }, 'Held back, do not contact'],
  [{ state: 'held', reason: 'own_company' }, 'Held back, your own company'],
  [{ state: 'held', reason: 'left_out' }, 'Held back, in a list you leave out'],
  [{ state: 'held', reason: 'list_full' }, 'Held back, the list is full'],
  [{ state: 'held', reason: 'monthly_limit' }, 'Held back, credit limit of the month reached'],
  [{ state: 'held', reason: 'no_credits' }, 'Held back, no credits left'],
  [{ state: 'held', reason: 'customer' }, 'Held back, already a customer'],
  [{ state: 'held', reason: 'waiting_for_hubspot' }, 'Waiting for an answer from HubSpot'],
  [{ state: 'watching' }, 'Nothing, only watching'],
  [{ state: 'wrong' }, 'Marked as wrong'],
])('says what came of %j', (outcome, words) => {
  expect(describeOutcome(outcome)).toBe(words);
});

const names = {
  sites: [{ id: 'site', domain: 'acme.example' }],
  lists: [{ id: 'list', name: 'Stores' }],
};
const visits = {
  kind: 'page_viewed',
  siteId: 'site',
  pathContains: '/pricing',
  times: 2,
  withinDays: 7,
} as const;
const tools = {
  kind: 'technology_changed',
  sheetId: 'list',
  technologies: ['salla', 'zid'],
  change: 'started',
} satisfies SignalSettings;
const jobs = {
  kind: 'job_posted',
  sheetId: 'list',
  words: ['Buyer', 'Plant Manager'],
  lookIn: 'title',
} satisfies SignalSettings;

test.each<[SignalSettings, string]>([
  [visits, 'acme.example, pages with /pricing in the address, twice in 7 days'],
  [{ ...visits, pathContains: '', times: 1 }, 'acme.example, any page'],
  [{ kind: 'form_sent', siteId: 'site', pathContains: '' }, 'acme.example, any form'],
  [
    { kind: 'form_sent', siteId: 'other', pathContains: '/demo' },
    'A deleted website, any form on pages with /demo in the address',
  ],
  [tools, 'Stores, Salla or Zid started'],
  [
    { ...tools, technologies: ['zid'], change: 'any', sheetId: 'other' },
    'A deleted list, Zid started or stopped',
  ],
  [jobs, 'Stores, jobs with Buyer or Plant Manager in the title'],
  [{ ...jobs, words: ['robot'], lookIn: 'post' }, 'Stores, jobs with robot anywhere in the post'],
  [{ kind: 'funding_raised', sheetId: 'list', amountFrom: null }, 'Stores, any round'],
  [
    { kind: 'funding_raised', sheetId: 'other', amountFrom: 5_000_000 },
    'A deleted list, rounds from $5 million',
  ],
  [{ kind: 'meeting', change: 'booked' }, 'Calendly, booked meetings'],
  [{ kind: 'meeting', change: 'cancelled' }, 'Calendly, cancelled meetings'],
  [{ kind: 'meeting', change: 'any' }, 'Calendly, booked or cancelled meetings'],
])('says what %j watches', (settings, words) => {
  expect(describeWatch(settings, names)).toBe(words);
});
