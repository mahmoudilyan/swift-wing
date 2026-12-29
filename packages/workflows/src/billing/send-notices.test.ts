import { randomUUID } from 'node:crypto';
import {
  createSite,
  lockCredits,
  recordNotice,
  reserveSearchCredits,
  settleSearchCredits,
  storeVisit,
  usageMonth,
} from '@swift-wing/database';
import type { NewNotice } from '@swift-wing/database';
import { beforeEach, expect, test } from 'vitest';
import { openBillingWorker } from '../../tests/billing-worker.ts';

const { clock, createWorkspace, database, directory, everything, open, send } =
  await openBillingWorker();
const minuteMs = 60_000;

beforeEach(async () => {
  send.mockReset();
  send.mockResolvedValue();
  await database.execute('delete from workspaces');
  clock.at = new Date();
});

async function createNotice(change: Partial<NewNotice> = {}) {
  const workspaceId = await createWorkspace('org_notices');
  await recordNotice(database, {
    workspaceId,
    kind: 'run_paused',
    key: 'run:1:1',
    subject: 'Work email paused at your 500 credit limit',
    text: '92 of 104 leads are done. Raise the limit to carry on.',
    path: '/lists/1',
    ...change,
  });
  return workspaceId;
}

test('sends every member who wants it one plain email', async () => {
  await createNotice();
  const { run } = open(everything);
  await run('sendNotices');
  await run('sendNotices');

  expect(send.mock.calls.map(([{ to }]) => to)).toEqual(['ada@example.com', 'grace@example.com']);
  expect(send.mock.calls[0]?.[0]).toEqual({
    to: 'ada@example.com',
    subject: 'Work email paused at your 500 credit limit',
    text: `92 of 104 leads are done. Raise the limit to carry on.

https://app.example.com/lists/1

Swiftwing
Change these emails: https://app.example.com/settings
`,
  });
});

test('tells everybody once that a new website works', async () => {
  const workspaceId = await createWorkspace('org_website');
  const site = await createSite(database, {
    ...{ workspaceId, userId: 'user_ada', domain: 'acme.example', consent: 'always' },
  });
  if (site.status !== 'created') {
    throw new Error(site.status);
  }
  const { siteId } = site;
  const visit = () =>
    storeVisit(database, {
      ...{ workspaceId, siteId, visitorId: randomUUID(), at: clock.at },
      events: [
        {
          ...{ id: randomUUID(), kind: 'page', path: '/', title: 'Acme', referrer: '' },
          at: clock.at.toISOString(),
        },
      ],
    });
  const { run } = open(everything);
  await run('sendNotices');
  expect(send).not.toHaveBeenCalled();

  await visit();
  await run('sendNotices');
  clock.at = new Date(clock.at.getTime() + minuteMs);
  await visit();
  await run('sendNotices');

  expect(send.mock.calls.map(([{ to }]) => to)).toEqual(['ada@example.com', 'grace@example.com']);
  expect(send.mock.calls[0]?.[0]).toMatchObject({
    subject: 'The first visit to acme.example came in',
    text: `The code on acme.example works. Swiftwing counts its visits from now on.

https://app.example.com/settings/website-script?site=${siteId}

Swiftwing
Change these emails: https://app.example.com/settings
`,
  });
});

test('repeats only the address that failed, less often as time passes, for a day', async () => {
  await createNotice();
  const { run } = open(everything);
  send.mockImplementation(({ to }) =>
    to.startsWith('grace') ? Promise.reject(new Error('Mailbox full')) : Promise.resolve(),
  );
  await run('sendNotices');
  await run('sendNotices');
  expect(send.mock.calls.map(([{ to }]) => to.split('@')[0])).toEqual(['ada', 'grace', 'grace']);

  send.mockClear();
  for (let minute = 0; minute < 30; minute += 1) {
    clock.at = new Date(clock.at.getTime() + minuteMs);
    if (minute >= 10) {
      await run('sendNotices');
    }
  }
  expect(send.mock.calls.length).toBeLessThanOrEqual(2);

  send.mockClear();
  clock.at = new Date(clock.at.getTime() + 24 * 60 * minuteMs);
  await run('sendNotices');
  expect(send).not.toHaveBeenCalled();
});

test('tries again when Clerk does not list the members', async () => {
  await createNotice();
  directory.listMembers.mockRejectedValueOnce(new Error('Clerk is down'));
  const { run } = open(everything);
  await run('sendNotices');
  expect(send).not.toHaveBeenCalled();
  await run('sendNotices');
  expect(send).toHaveBeenCalledTimes(2);
});

test('without a mail server nothing is sent, and Stripe is not needed', async () => {
  await createNotice();
  const { names, run } = open();
  directory.listMembers.mockClear();
  await run('sendNotices');

  expect(names).toEqual(['sendNotices', 'deleteOldStripeEvents', 'purgeDeletedWorkspaces']);
  expect(send).not.toHaveBeenCalled();
  expect(directory.listMembers).not.toHaveBeenCalled();
});

test('warns once when fewer than 1,000 credits are left', async () => {
  const workspaceId = await createWorkspace('org_low');
  clock.at = new Date('2026-12-15T12:00:00Z');
  const month = usageMonth(clock.at);
  await database.transaction(async (transaction) => {
    await lockCredits(transaction, { workspaceId, month });
    await reserveSearchCredits(transaction, { workspaceId, month, micros: 1_060_000 });
    await settleSearchCredits(transaction, {
      workspaceId,
      month,
      kind: 'people',
      releasedMicros: 1_060_000,
      spentMicros: 1_060_000,
    });
  });
  const { run } = open(everything);
  await run('sendNotices');
  await run('sendNotices');

  const { rows } = await database.execute('select kind, subject, text, path from notices');
  expect(rows).toEqual([
    {
      kind: 'low_credits',
      subject: 'Fewer than 1,000 credits left',
      text: '940 credits are left for December. 2,000 more arrive on 1 January.',
      path: '/settings/plan',
    },
  ]);
});
