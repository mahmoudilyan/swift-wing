import { hubspotObstacles, shownSignalKinds, signalKinds } from '@swift-wing/shared';
import type { SignalCheck } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { createHit, exampleNow, personHit, writeMoment } from '../../tests/signal-example.ts';
import {
  describeActions,
  describeCheck,
  describePrice,
  describeRow,
  describeUsual,
  describeWatchedList,
  describeWhen,
  findFix,
  findKind,
} from './describe-signals.ts';

const moments = { now: new Date(exampleNow), timeZone: 'UTC' };

test('the time gets less exact as it gets older', () => {
  expect(
    [0, 9, 59, 200, 1200, 9000].map((minutes) => describeWhen(writeMoment(minutes), moments)),
  ).toEqual([
    'Just now',
    '9 min ago',
    '59 min ago',
    'Today, 08:40',
    'Yesterday, 16:00',
    '22 Dec, 06:00',
  ]);
});

test('a company without a name is shown by its address', () => {
  const row = describeRow(
    createHit({ company: { name: '', domain: 'casaolmo.com' }, outcome: { state: 'wrong' } }),
    moments,
  );
  expect(row).toMatchObject({ company: 'casaolmo.com', isWrong: true, status: 'none' });
});

test('somebody without a company is shown by name, or else by email', () => {
  expect(describeRow(personHit, moments)).toMatchObject({
    company: 'Noor Haddad',
    event: 'Booked a meeting, Intro call',
  });
  const person = { name: null, email: 'noor.haddad@gmail.com' };
  expect(describeRow({ ...personHit, person }, moments).company).toBe('noor.haddad@gmail.com');
});

test('what has not started waits, and what runs says so', () => {
  const statusOf = (action: 'find_email' | null) =>
    describeRow(createHit({ outcome: { state: 'running', action, results: [] } }), moments).status;
  expect(statusOf(null)).toBe('queued');
  expect(statusOf('find_email')).toBe('running');
});

test('only an account that is out has a way to fix it', () => {
  expect(findFix({ action: 'post_to_slack', code: 'signed_out' })).toEqual({
    words: 'Sign in again',
    to: '/settings/integrations/slack',
  });
  expect(findFix({ action: 'send_to_hubspot', code: 'not_connected' })?.words).toBe('Connect');
  expect(findFix({ action: 'find_email', code: 'signed_out' })).toBeNull();
  expect(findFix({ action: null, code: null })).toBeNull();
});

test('every state of the last check has its words', () => {
  const lastVisitAt = writeMoment(2);
  const checks: SignalCheck[] = [
    { state: 'off', since: null },
    { state: 'off', since: '2026-12-12T09:00:00.000Z' },
    { state: 'site_deleted' },
    { state: 'list_deleted' },
    { state: 'account_missing' },
    { state: 'account_signed_out', since: '2026-12-23T09:00:00.000Z' },
    { state: 'account_refused' },
    ...hubspotObstacles.map((obstacle): SignalCheck => ({
      ...{ state: 'hubspot_not_ready', obstacle, since: null, waiting: 2 },
    })),
    { state: 'hubspot_silent', waiting: 2 },
    { state: 'failing', count: 4, action: 'post_to_slack', code: 'signed_out', detail: null },
    { state: 'waiting_for_script' },
    { state: 'silent', lastVisitAt: writeMoment(1200) },
    { state: 'live', lastVisitAt },
    { state: 'checking', done: 640, total: 2100 },
    { state: 'checked', at: writeMoment(200) },
    { state: 'limit_reached', credits: 100 },
    { state: 'limit_reached', credits: 1 },
    { state: 'no_credits' },
    { state: 'watching', checkedAt: null },
    { state: 'watching', checkedAt: writeMoment(200) },
  ];
  expect(
    checks.map((check) => {
      const { status, words } = describeCheck(check, moments);
      return `${status}: ${words}`;
    }),
  ).toEqual([
    'paused: Off',
    'paused: Off since 12 Dec',
    'failed: The website was deleted',
    'failed: The list was deleted',
    'failed: Calendly is not connected',
    'failed: Calendly signed out on 23 Dec',
    'failed: Calendly sends no messages',
    "failed: Waits, HubSpot isn't set up",
    "failed: Waits, HubSpot isn't connected",
    'failed: Waits, HubSpot signed out',
    'failed: Waits for a new HubSpot sign-in',
    "failed: Waits, HubSpot doesn't answer",
    'failed: Not posted, Slack signed out, 4 times',
    'queued: Waits for the website script',
    'failed: No visit since yesterday, 16:00',
    'done: Live, 2 minutes ago',
    'running: Checking 640 of 2,100',
    'done: Today, 08:40',
    'capped: Stopped at 100 credits',
    'capped: Stopped at 1 credit',
    'capped: Stopped, no credits left',
    'queued: Waits for the first check',
    'done: Today, 08:40',
  ]);
});

test('says how many companies of a list are watched, how many are not and why', () => {
  const describe = (companyCount: number, withoutWebsite: number) =>
    describeWatchedList('job_posted', { companyCount, withoutWebsite });
  expect(describe(84, 0)).toBe('84 companies are watched.');
  expect(describe(1, 1)).toBe(
    '1 company is watched. 1 company has no website address and is not watched.',
  );
  expect(describe(0, 12)).toBe(
    'No company in this list can be watched. 12 companies have no website address and are not watched.',
  );
  expect(describe(1240, 0)).toBe(
    'The first 1,000 companies are watched. 240 more are not, because one signal watches at most 1,000.',
  );
  expect(describeWatchedList('technology_changed', { companyCount: 1, withoutWebsite: 4 })).toBe(
    '1 company has a website to check',
  );
});

test('each kind says what one signal costs', () => {
  expect(signalKinds.map(describePrice)).toEqual([
    ...['No credits', 'No credits', 'No credits'],
    ...['0.1 credits a job post', '1 credit a round', 'No credits'],
  ]);
});

test('every kind has its own page to make one', () => {
  expect(['page', 'form', 'job', 'funding', 'tool', 'meeting'].map(findKind)).toEqual(
    shownSignalKinds,
  );
  expect(findKind('news')).toBeUndefined();
});

test('the actions read as one line', () => {
  expect(describeActions([])).toBe('Nothing, only watch');
  expect(describeActions([{ type: 'find_email' }, { type: 'send_to_hubspot' }])).toBe(
    'Find work email, send to HubSpot',
  );
});

test('the usual pause between visits reads naturally', () => {
  expect([1, 20, 60, 300].map(describeUsual)).toEqual([
    'every minute',
    'every 20 minutes',
    'every hour',
    'every 5 hours',
  ]);
});
