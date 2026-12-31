import { randomUUID } from 'node:crypto';
import { maximumWatchedCompanies, signalOptionsSchema } from '@swift-wing/shared';
import { eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  answerWaitingHits,
  indexWorkspaceChanges,
  listWaitingHits,
  listWatchedCompanies,
  readSignalOptions,
  readSignalRoom,
  recordHit,
} from '../src/index.ts';
import { sheetRows, trackedSignals } from '../src/schema/index.ts';
import { createLeadList, createWorkspace } from './lead-list.ts';
import type { TestLead } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';
import { createSignal } from './signal-fixture.ts';
import { after, dayMs, inMinutes, start } from './signal-world.ts';

const database = await openTestDatabase();
const fields = ['company', 'company_domain'] as const;
const numbered = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    company: `Store ${String(index)}`,
    company_domain: `store-${String(count - index).padStart(4, '0')}.example`,
  }));

async function openWatch(
  leads: readonly TestLead[],
  change: Partial<typeof trackedSignals.$inferInsert> = {},
  allowanceMicros: number | null = null,
) {
  const workspaceId = await createWorkspace(database, allowanceMicros);
  const { sheetId } = await createLeadList(database, { workspaceId, fields, leads });
  await indexWorkspaceChanges(database, { workspaceId });
  const signalId = await createSignal(database, {
    ...{ workspaceId, sheetId, name: 'Hiring', createdBy: 'user_1', enabledSince: start },
    ...{ kind: 'job_posted', monthlyLimitMicros: 100_000, restDays: 7 },
    settings: { kind: 'job_posted', sheetId, words: ['Buyer'], lookIn: 'title' },
    ...change,
  });
  return { workspaceId, sheetId, signalId };
}

type Watch = Awaited<ReturnType<typeof openWatch>>;

function post({ signalId, workspaceId }: Watch, domain: string, at = start) {
  return database.transaction((transaction) =>
    recordHit(transaction, {
      ...{ signalId, workspaceId, at, happenedAt: at, dedupeKey: randomUUID() },
      ...{ company: { domain, name: '' }, person: null, source: 'job_post' },
      facts: {
        ...{ kind: 'job_posted', title: 'Buyer', place: '' },
        ...{ link: 'https://jobs.example/1', publishedOn: '2026-12-28' },
      },
    }),
  );
}

test('watches the first 1,000 companies of a list, and the next when one leaves', async () => {
  const { sheetId, signalId, workspaceId } = await openWatch(numbered(maximumWatchedCompanies + 5));
  const readAll = async () => {
    const domains: string[] = [];
    for (;;) {
      const next = await listWatchedCompanies(database, {
        ...{ signalId, limit: 400, after: domains.at(-1) ?? '' },
      });
      if (next.length === 0) {
        return domains;
      }
      domains.push(...next);
    }
  };

  const first = await readAll();
  expect(first).toHaveLength(maximumWatchedCompanies);
  expect(first[0]).toBe('store-0006.example');
  await database.update(sheetRows).set({ deletedAt: start }).where(eq(sheetRows.position, 1));
  await indexWorkspaceChanges(database, { workspaceId });
  expect((await readAll())[0]).toBe('store-0005.example');
  expect(sheetId).not.toBe('');
});

test('counts the companies of a list that have no website', async () => {
  const { sheetId, workspaceId } = await openWatch([
    { company: 'Noor', company_domain: 'noor.example' },
    { company: 'noor ' },
    { company: 'Oud' },
    { company: 'OUD' },
    { company: 'Salla shop', company_domain: 'salla.sa/oud' },
    { company_domain: 'pearl.example' },
  ]);
  const options = signalOptionsSchema.parse(
    await readSignalOptions(database, {
      ...{ workspaceId, at: start, platformsSetUp: [], signingSecret: null },
      webhooks: { setUp: true, allowsPrivate: false },
    }),
  );
  expect(options.lists.find(({ id }) => id === sheetId)).toMatchObject({
    companyCount: 2,
    withoutWebsite: 2,
  });
});

test('asks about no company that rests or is left out', async () => {
  const domains = ['noor.example', 'oud.example', 'pearl.example'];
  const watch = await openWatch(domains.map((domain) => ({ company_domain: domain })));
  const other = await createLeadList(database, {
    ...{ workspaceId: watch.workspaceId, fields },
    leads: [{ company_domain: 'pearl.example' }],
  });
  await indexWorkspaceChanges(database, { workspaceId: watch.workspaceId });
  await database
    .update(trackedSignals)
    .set({ leaveOutSheetIds: [other.sheetId] })
    .where(eq(trackedSignals.id, watch.signalId));
  await post(watch, 'noor.example');

  const read = (at: Date) => readSignalRoom(database, { signalId: watch.signalId, domains, at });
  expect(await read(inMinutes(1))).toEqual({ companies: ['oud.example'], room: 49 });
  expect((await read(after(8 * dayMs))).companies).toEqual(['noor.example', 'oud.example']);
});

test.each([
  ['the most of a day', { mostPerDay: 1 }, null, 1],
  ['the credits of its month', { monthlyLimitMicros: 3000 }, null, 3],
  ['the credits of the workspace', {}, 2999, 2],
])('has room only for %s', async (_, change, allowanceMicros, room) => {
  const watch = await openWatch(
    [{ company_domain: 'noor.example' }],
    { restDays: 0, ...change },
    allowanceMicros,
  );
  const read = async () =>
    (
      await readSignalRoom(database, {
        ...{ signalId: watch.signalId, domains: ['noor.example'], at: start },
      })
    ).room;
  expect(await read()).toBe(room);
  await post(watch, 'noor.example');
  expect(await read()).toBe(room - 1);
});

test('a hit that waits for HubSpot takes room until it is answered, and its company rests', async () => {
  const domains = ['noor.example', 'oud.example', 'pearl.example'];
  const watch = await openWatch(
    domains.map((domain) => ({ company_domain: domain })),
    { leaveOutCustomers: true, mostPerDay: 5, monthlyLimitMicros: 3000 },
  );
  const { signalId, workspaceId } = watch;
  const read = (at: Date) => readSignalRoom(database, { signalId, domains, at });
  await post(watch, 'noor.example');
  await post(watch, 'oud.example');
  const later = after(40 * dayMs);
  expect(await read(later)).toEqual({ companies: ['pearl.example'], room: 1 });
  await post(watch, 'pearl.example');
  await post(watch, 'pearl.example');
  expect(await read(later)).toEqual({ companies: [], room: 0 });

  const waiting = await listWaitingHits(database, {
    ...{ workspaceId, at: later, isAsking: true, limit: 10 },
  });
  const answers = waiting.map((hit) => ({ ...hit, isCustomer: hit.domain !== 'oud.example' }));
  await answerWaitingHits(database, { workspaceId, at: later, answers });
  expect(await read(later)).toEqual({ companies: ['noor.example', 'pearl.example'], room: 2 });
});

test('leaves the choice about rest alone while a hit waits', async () => {
  const watch = await openWatch([{ company_domain: 'noor.example' }], {
    ...{ leaveOutCustomers: true, restDays: 0, mostPerDay: 2 },
  });
  await post(watch, 'noor.example');
  const { signalId } = watch;
  expect(
    await readSignalRoom(database, { signalId, domains: ['noor.example'], at: start }),
  ).toEqual({ companies: ['noor.example'], room: 1 });
});
