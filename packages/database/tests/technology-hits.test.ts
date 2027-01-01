import { randomUUID } from 'node:crypto';
import type { SignalSettings, SiteCheck, TechnologySlug } from '@swift-wing/shared';
import { eq, sql } from 'drizzle-orm';
import { afterEach, expect, test } from 'vitest';
import {
  claimSiteChecks,
  createLeadList as createLiveList,
  deliverNextChange,
  findKnownSiteCheck,
  indexWorkspaceChanges,
  keepSiteCheck,
  purgeSiteChecks,
  releaseSiteChecks,
  saveSiteCheck,
  seedSiteChecks,
} from '../src/index.ts';
import { siteChecks, technologyChanges, trackedSignals } from '../src/schema/index.ts';
import {
  createAutomation,
  define,
  deliverEvents,
  listEnrollments,
  make,
} from './automation-fixture.ts';
import { createLeadList, createWorkspace } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';
import { createSignal } from './signal-fixture.ts';
import { after, dayMs, start } from './signal-world.ts';

const database = await openTestDatabase();
const checkEveryMs = 7 * dayMs;

afterEach(async () => {
  await database.delete(trackedSignals);
  await database.delete(siteChecks);
});

type Watch = Partial<Omit<Extract<SignalSettings, { kind: 'technology_changed' }>, 'kind'>>;

async function watchList(list: { workspaceId: string; sheetId: string }, watch: Watch = {}) {
  const { workspaceId, sheetId } = list;
  const signalId = await createSignal(database, {
    ...{ workspaceId, sheetId, name: 'Zid', createdBy: 'user_1', enabledSince: start },
    kind: 'technology_changed',
    settings: {
      ...{ kind: 'technology_changed', sheetId, technologies: ['zid'], change: 'any' },
      ...watch,
    },
  });
  const { workflowId } = await createAutomation(database, {
    workspaceId,
    definition: define({ type: 'signal_happens', sheetId: null, signalId }, [make.wait()]),
  });
  return { signalId, workflowId };
}

async function openWatch(domains: readonly string[], watch: Watch = {}) {
  const workspaceId = await createWorkspace(database);
  const list = await createLeadList(database, {
    workspaceId,
    fields: ['company', 'company_domain'],
    leads: domains.map((domain) => ({ company: `Store ${domain}`, company_domain: domain })),
  });
  await indexWorkspaceChanges(database, { workspaceId });
  return { ...list, ...(await watchList(list, watch)) };
}

async function listHits(signalId: string) {
  const { rows } = await database.execute(
    sql`select facts ->> 'change' as change, company_domain, company_name, hold_reason, row_id
      from signal_hits where signal_id = ${signalId} order by happened_at, company_domain`,
  );
  return rows;
}

type Part = { part: TechnologySlug[] };
type Answer = Part | TechnologySlug[] | Exclude<SiteCheck['state'], 'live'> | 'fails';

async function checkAll(at: Date, answers: Record<string, Answer>) {
  await seedSiteChecks(database, { at });
  const round = randomUUID();
  const until = new Date(at.getTime() + 60_000);
  const domains = await claimSiteChecks(database, { at, until, limit: 100, round });
  for (const domain of domains) {
    const answer = answers[domain] ?? [];
    const found =
      typeof answer === 'string'
        ? { state: answer === 'fails' ? ('blocked' as const) : answer, technologies: [] }
        : 'part' in answer
          ? { state: 'live' as const, technologies: answer.part, isCut: true }
          : { state: 'live' as const, technologies: answer };
    await saveSiteCheck(database, {
      ...{ domain, round, at },
      check: answer === 'fails' ? null : { ...found, countryHint: null },
    });
  }
  const delivered = [];
  for (;;) {
    const change = await deliverNextChange(database, { at, exceptIds: [] });
    if (change.status === 'none') {
      return { domains, delivered };
    }
    delivered.push(change);
  }
}

test('makes one hit when a page starts to use Zid after a check without it', async () => {
  const { rowIds, signalId, workflowId } = await openWatch(['noor.example', 'other.example']);

  expect(await checkAll(start, { 'other.example': ['zid'] })).toEqual({
    domains: ['noor.example', 'other.example'],
    delivered: [],
  });
  expect((await checkAll(after(dayMs), {})).domains).toEqual([]);
  const { delivered } = await checkAll(after(checkEveryMs), {
    'noor.example': ['zid'],
    'other.example': ['zid'],
  });
  expect(delivered).toMatchObject([{ status: 'delivered', started: 1, errors: [] }]);
  await checkAll(after(2 * checkEveryMs), { 'noor.example': ['zid'], 'other.example': ['zid'] });

  expect(await listHits(signalId)).toEqual([
    {
      change: 'started',
      company_domain: 'noor.example',
      company_name: 'Store noor.example',
      hold_reason: null,
      row_id: rowIds[0],
    },
  ]);
  await deliverEvents(database);
  expect(await listEnrollments(database, workflowId)).toHaveLength(1);
});

test('learns nothing about a missing tool from a page that broke off', async () => {
  const { signalId } = await openWatch(['noor.example']);
  const weeks: Answer[] = [{ part: ['salla'] }, ['salla', 'zid']];
  const broken = { part: ['salla' as const] };
  for (const [week, answer] of [...weeks, broken, broken, broken, ['zid' as const]].entries()) {
    await checkAll(after(week * checkEveryMs), { 'noor.example': answer });
  }
  expect(await listHits(signalId)).toEqual([]);

  for (const week of [6, 7]) {
    await checkAll(after(week * checkEveryMs), { 'noor.example': [] });
  }
  expect(await listHits(signalId)).toMatchObject([{ change: 'stopped' }]);

  await checkAll(after(14 * checkEveryMs), { 'noor.example': broken });
  await checkAll(after(15 * checkEveryMs), { 'noor.example': ['zid'] });
  expect(await listHits(signalId)).toHaveLength(1);
});

test('does not take the tools of an earlier check for those of a page that broke off', async () => {
  const domain = 'noor.example';
  await openWatch([domain]);
  await keepSiteCheck(database, {
    domain,
    check: {
      ...{ state: 'live', technologies: ['zid'], checkedAt: start, countryHint: null },
      ...{ emails: [], phones: [], whatsapp: null, instagram: null },
      ...{ tiktok: null, snapchat: null, commercialRegistration: null, productCount: null },
    },
  });
  expect(await findKnownSiteCheck(database, { domain, at: after(dayMs) })).toMatchObject({
    technologies: ['zid'],
  });

  await checkAll(after(checkEveryMs), { [domain]: { part: ['salla'] } });

  const at = after(checkEveryMs + dayMs);
  expect(await findKnownSiteCheck(database, { domain, at })).toBeUndefined();
});

test.each<Answer>(['blocked', 'gone', 'fails'])(
  'makes no hit of a page that is %s',
  async (answer) => {
    const { signalId } = await openWatch(['noor.example']);
    const weeks: Answer[] = [answer, ['zid'], answer, answer, answer];
    for (const [week, given] of weeks.entries()) {
      await checkAll(after(week * checkEveryMs), { 'noor.example': given });
    }

    expect(await listHits(signalId)).toEqual([]);
  },
);

test('says stopped only after two checks without it, with failed ones in between', async () => {
  const { signalId } = await openWatch(['noor.example']);
  const weeks: Answer[] = [['zid'], [], 'blocked', ['zid'], [], 'blocked', []];
  const found: number[] = [];
  for (const [week, given] of weeks.entries()) {
    await checkAll(after(week * checkEveryMs), { 'noor.example': given });
    found.push((await listHits(signalId)).length);
  }

  expect(found).toEqual([0, 0, 0, 0, 0, 0, 1]);
  expect(await listHits(signalId)).toMatchObject([{ change: 'stopped' }]);
  await checkAll(after(7 * checkEveryMs), { 'noor.example': ['zid'] });
  expect(await listHits(signalId)).toMatchObject([{ change: 'stopped' }, { change: 'started' }]);
});

test('makes nothing of a tool that many websites lose at once, and notices a later stop', async () => {
  const domains = Array.from({ length: 10 }, (_, index) => `store${String(index)}.example`);
  const { signalId } = await openWatch(domains, { change: 'stopped' });
  const without = (count: number): Record<string, Answer> =>
    Object.fromEntries(
      domains.map((domain, index): [string, Answer] => [domain, index < count ? [] : ['zid']]),
    );
  await checkAll(start, without(0));
  await checkAll(after(checkEveryMs), without(4));
  const { delivered } = await checkAll(after(2 * checkEveryMs), without(4));

  expect(delivered).toMatchObject([{ status: 'refused', technology: 'zid', lost: 4, checked: 10 }]);
  expect(await listHits(signalId)).toEqual([]);

  await checkAll(after(3 * checkEveryMs), without(3));
  await checkAll(after(4 * checkEveryMs), without(3));
  expect(await listHits(signalId)).toHaveLength(3);
});

test('gives each website to one worker, and again when a worker is gone', async () => {
  await openWatch(['a.example', 'b.example', 'c.example']);
  await seedSiteChecks(database, { at: start });
  const claim = (at: Date) =>
    claimSiteChecks(database, {
      ...{ at, limit: 2, round: randomUUID() },
      until: new Date(at.getTime() + 60_000),
    });
  const claimed = await Promise.all(Array.from({ length: 5 }, () => claim(start)));

  expect(claimed.flat()).toHaveLength(2);
  expect(await claim(after(30_000))).toEqual([]);
  expect(await claim(after(61_000))).toHaveLength(2);
});

test('gives a claim back, and saves nothing that another worker took over', async () => {
  await openWatch(['a.example']);
  await seedSiteChecks(database, { at: start });
  const claim = async (round: string, at: Date) =>
    claimSiteChecks(database, {
      ...{ at, limit: 5, round },
      until: new Date(at.getTime() + 60_000),
    });
  const [first, second] = [randomUUID(), randomUUID()];
  const domains = await claim(first, start);
  await releaseSiteChecks(database, { round: first, domains });
  expect(await claim(second, start)).toEqual(['a.example']);

  const checked = {
    ...{ domain: 'a.example', at: start },
    check: { state: 'live' as const, technologies: [], countryHint: null },
  };
  expect(await saveSiteCheck(database, { ...checked, round: first })).toBe(false);
  expect(await saveSiteCheck(database, { ...checked, round: second })).toBe(true);
  expect(await saveSiteCheck(database, { ...checked, round: second })).toBe(false);
});

test('checks only real websites of lists that a signal watches now', async () => {
  const { workspaceId } = await openWatch(['a.example', 'salla.sa', 'not a website']);
  const off = await openWatch(['off.example']);
  await database
    .update(trackedSignals)
    .set({ enabledSince: null })
    .where(eq(trackedSignals.id, off.signalId));

  expect((await checkAll(start, {})).domains).toEqual(['a.example']);
  await database.update(trackedSignals).set({ enabledSince: null });
  expect((await checkAll(after(checkEveryMs), {})).domains).toEqual([]);
  expect(workspaceId).not.toBe(off.workspaceId);
});

test('watches the companies of a live list', async () => {
  const workspaceId = await createWorkspace(database);
  await createLeadList(database, {
    workspaceId,
    fields: ['name', 'company', 'company_domain'],
    leads: [{ name: 'Sara', company: 'Noor', company_domain: 'noor.example' }],
  });
  await indexWorkspaceChanges(database, { workspaceId });
  const sheetId = randomUUID();
  const isAtNoor = {
    ...{ kind: 'rule' as const, id: 'a', field: 'company' as const },
    ...{ operator: 'any_of' as const, values: ['Noor'] },
  };
  const rules = { kind: 'group' as const, id: 'top', match: 'all' as const, rules: [isAtNoor] };
  const live = { workspaceId, requestId: sheetId, name: 'Everybody', isLive: true, rules };
  await createLiveList(database, live);
  const { signalId, workflowId } = await watchList({ workspaceId, sheetId });

  await checkAll(start, {});
  await checkAll(after(checkEveryMs), { 'noor.example': ['zid'] });

  expect(await listHits(signalId)).toMatchObject([{ company_name: 'Noor', hold_reason: null }]);
  await deliverEvents(database);
  expect(await listEnrollments(database, workflowId)).toMatchObject([{ sheetId }]);
});

test('acts on a company that is still in the list, for the signals that ask for it', async () => {
  const started = await openWatch(['noor.example'], { change: 'started' });
  const stopped = await openWatch(['noor.example'], { change: 'stopped' });
  const salla = await openWatch(['noor.example'], { technologies: ['salla'] });
  const left = await openWatch(['noor.example']);
  await checkAll(start, {});
  await left.remove(0);
  await checkAll(after(checkEveryMs), { 'noor.example': ['zid'] });

  expect(await listHits(started.signalId)).toHaveLength(1);
  for (const { signalId } of [stopped, salla, left]) {
    expect(await listHits(signalId)).toEqual([]);
  }
});

test('one change makes one hit when many workers deliver it', async () => {
  const { signalId } = await openWatch(['noor.example']);
  await checkAll(start, {});
  await seedSiteChecks(database, { at: after(checkEveryMs) });
  const at = after(checkEveryMs);
  const round = randomUUID();
  await claimSiteChecks(database, { at, until: after(checkEveryMs + 1), limit: 5, round });
  await saveSiteCheck(database, {
    ...{ domain: 'noor.example', round, at },
    check: { state: 'live', technologies: ['zid'], countryHint: null },
  });
  const deliver = () => deliverNextChange(database, { at, exceptIds: [] });
  await Promise.all(Array.from({ length: 6 }, deliver));
  await database.update(technologyChanges).set({ deliveredAt: null });
  await Promise.all(Array.from({ length: 6 }, deliver));

  expect(await listHits(signalId)).toHaveLength(1);
});

test('takes a website that nobody watched for long as new', async () => {
  const { signalId } = await openWatch(['noor.example']);
  await checkAll(start, {});
  await checkAll(after(40 * dayMs), { 'noor.example': ['zid'] });
  expect(await listHits(signalId)).toEqual([]);
  await checkAll(after(47 * dayMs), { 'noor.example': [] });
  await checkAll(after(54 * dayMs), { 'noor.example': [] });
  expect(await listHits(signalId)).toMatchObject([{ change: 'stopped' }]);

  await purgeSiteChecks(database, { checksBefore: after(60 * dayMs), changesBefore: start });
  expect(await database.$count(siteChecks)).toBe(1);
  await database.delete(trackedSignals);
  await purgeSiteChecks(database, { checksBefore: after(60 * dayMs), changesBefore: start });
  expect(await database.$count(siteChecks)).toBe(0);
});
