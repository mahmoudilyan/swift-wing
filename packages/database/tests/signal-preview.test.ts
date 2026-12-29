import { randomUUID } from 'node:crypto';
import { mostPreviewCompanies } from '@swift-wing/shared';
import type { PreviewSignal, SignalSettings } from '@swift-wing/shared';
import { afterEach, beforeEach, expect, test } from 'vitest';
import {
  addToDoNotContact,
  claimDataSource,
  indexWorkspaceChanges,
  previewSignal,
  recordVisitHits,
} from '../src/index.ts';
import {
  siteChecks,
  siteVisitors,
  technologyChanges,
  trackedSignals,
} from '../src/schema/index.ts';
import { createLeadList } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';
import { inMinutes, openSignalWorld, sendForm, start } from './signal-world.ts';

const database = await openTestDatabase();
const minutesPerDay = 24 * 60;
const inDays = (days: number) => inMinutes(days * minutesPerDay);

beforeEach(async () => {
  await claimDataSource(database, { mode: 'live', at: new Date() });
  await database.update(siteVisitors).set({ pendingSince: null });
});

afterEach(async () => {
  await database.delete(trackedSignals);
  await database.delete(siteChecks);
});

type World = Awaited<ReturnType<typeof openSignalWorld>>;
type Change = Partial<Omit<PreviewSignal, 'settings'>>;

function pages({ siteId }: World, times = 3, pathContains = '/pricing'): SignalSettings {
  return { kind: 'page_viewed', siteId, pathContains, times, withinDays: 7 };
}

async function preview(
  { sheetId, workspaceId }: Pick<World, 'sheetId' | 'workspaceId'>,
  settings: SignalSettings,
  change: Change = {},
) {
  const rules = {
    ...{ sheetId, restDays: 7, mostPerDay: 50 },
    ...{ leaveOutCustomers: false, leaveOutSheetIds: [], actions: [] },
  };
  const signal = { ...rules, settings, ...change };
  const result = await previewSignal(database, { workspaceId, at: inDays(10), signal });
  if (result.status !== 'previewed') {
    throw new Error(result.status);
  }
  return result.preview;
}

async function visitAs(world: World, name: string, times: number, from = start) {
  const visitorId = randomUUID();
  await world.visit(visitorId, [sendForm(`sara@${name}.example`)], from);
  await world.viewPricing(visitorId, times, from);
  return visitorId;
}

test('says what the engine would have done with the same visits and the same rules', async () => {
  const world = await openSignalWorld(database);
  const { sheetId: customers } = await createLeadList(database, {
    workspaceId: world.workspaceId,
    fields: ['company_domain'],
    leads: [{ company_domain: 'cedar.example' }],
  });
  await indexWorkspaceChanges(database, { workspaceId: world.workspaceId });
  await addToDoNotContact(database, {
    workspaceId: world.workspaceId,
    leadKeys: [{ kind: 'email', key: 'sara@palm.example' }],
  });
  const rules = { restDays: 5, mostPerDay: 2, leaveOutSheetIds: [customers] };
  const { signalId } = await world.trackPages(rules);
  const days = [
    { day: 0, visits: { noor: 3, river: 2, palm: 4, cedar: 3, osprey: 5, lotus: 3 } },
    { day: 1, visits: { acme: 3, lotus: 3 } },
    { day: 8, visits: { noor: 3, lotus: 3 } },
  ];
  for (const { day, visits } of days) {
    for (const [index, [name, times]] of Object.entries(visits).entries()) {
      await visitAs(world, name, times, inMinutes(day * minutesPerDay + index * 10));
      await recordVisitHits(database, {
        at: inMinutes(day * minutesPerDay + index * 10 + 9),
        limit: 20,
      });
    }
  }

  const hits = await world.listHits(signalId);
  const byCompany = Map.groupBy(hits, ({ companyDomain }) => companyDomain);
  const wentIn = [...byCompany].filter(([, own]) => own.some(({ holdReason }) => !holdReason));
  const previewed = await preview(world, pages(world), rules);

  expect(byCompany.size).toBe(6);
  expect(wentIn.map(([domain]) => domain).toSorted()).toEqual([
    ...['lotus.example', 'noor.example', 'osprey.example'],
  ]);
  expect(previewed).toMatchObject({ companyCount: wentIn.length, shutOut: null });
  expect(
    previewed.companies
      .filter(({ heldFor }) => heldFor === null)
      .map(({ domain }) => domain)
      .toSorted(),
  ).toEqual(wentIn.map(([domain]) => domain).toSorted());
  expect(previewed.leftOut).toEqual({ own_company: 1, do_not_contact: 1, left_out: 1 });
  expect(previewed.leftOutCount).toBe(3);
  expect(previewed.seen).toMatchObject({ companies: 7, checked: 0 });
});

test('names the number of visits that leaves nobody, with the most that would do', async () => {
  const world = await openSignalWorld(database);
  await visitAs(world, 'noor', 2);
  await visitAs(world, 'acme', 4);

  const settings = pages(world, 5);
  expect(await preview(world, settings)).toMatchObject({
    companyCount: 0,
    companies: [],
    shutOut: {
      rule: 'times',
      most: 4,
      companyCount: 1,
      relaxed: { settings: { ...settings, times: 2 }, leaveOutSheetIds: [] },
    },
  });
});

test('names the page, and the lists left out, when they leave nobody', async () => {
  const world = await openSignalWorld(database);
  await visitAs(world, 'noor', 3);
  await indexWorkspaceChanges(database, { workspaceId: world.workspaceId });
  const other = pages(world, 3, '/careers');
  expect((await preview(world, other)).shutOut).toMatchObject({
    ...{ rule: 'page', most: null, companyCount: 1 },
    relaxed: { settings: { pathContains: '' } },
  });

  const { sheetId } = await createLeadList(database, {
    workspaceId: world.workspaceId,
    fields: ['company_domain'],
    leads: [{ company_domain: 'noor.example' }],
  });
  await indexWorkspaceChanges(database, { workspaceId: world.workspaceId });
  const settings: SignalSettings = { kind: 'form_sent', siteId: world.siteId, pathContains: '' };
  expect(await preview(world, settings, { leaveOutSheetIds: [sheetId] })).toMatchObject({
    leftOut: { left_out: 1 },
    companies: [{ domain: 'noor.example', heldFor: 'left_out' }],
    shutOut: { rule: 'left_out', relaxed: { leaveOutSheetIds: [] } },
  });
});

test('says nothing about a rule when nobody came at all', async () => {
  const world = await openSignalWorld(database);
  expect(await preview(world, pages(world))).toMatchObject({
    ...{ companyCount: 0, leftOutCount: 0, companies: [], shutOut: null },
    seen: { visits: 0, companies: 0, checked: 0 },
  });
});

test('counts what lookups may cost, without the emails it knows', async () => {
  const world = await openSignalWorld(database);
  await visitAs(world, 'noor', 3);
  await visitAs(world, 'river', 3);
  const { cost } = await preview(world, pages(world), {
    actions: [{ type: 'find_email' }, { type: 'find_phone' }],
  });
  const [email, phone] = cost.lines;
  expect(email).toMatchObject({ output: 'work_email', count: 0, micros: 0 });
  expect(phone).toMatchObject({ output: 'phone_number', count: 2 });
  expect(phone?.micros).toBeGreaterThan(0);
  expect(cost.totalMicros).toBe(phone?.micros);
});

test('reads the changes of websites in the list, and names the tools that leave nobody', async () => {
  const world = await openSignalWorld(database);
  const { workspaceId } = world;
  const { sheetId } = await createLeadList(database, {
    workspaceId,
    fields: ['company_domain'],
    leads: [{ company_domain: 'noor.example' }, { company_domain: 'river.example' }],
  });
  await indexWorkspaceChanges(database, { workspaceId });
  const checked = { state: 'live' as const, checkedAt: start, nextCheckAt: inDays(20) };
  await database.insert(siteChecks).values(
    ['noor.example', 'river.example', 'elsewhere.example'].map((domain, index) => ({
      ...{ ...checked, domain, firstSucceededAt: inDays(-7) },
      succeededAt: index === 1 ? inDays(-7) : start,
    })),
  );
  const change = { change: 'started' as const, episode: 2, round: randomUUID(), detectedAt: start };
  await database.insert(technologyChanges).values([
    { ...change, domain: 'noor.example', technology: 'zid' },
    { ...change, domain: 'elsewhere.example', technology: 'salla' },
    { ...change, domain: 'river.example', technology: 'salla', refusedAt: start },
    { ...change, domain: 'river.example', technology: 'zid', detectedAt: inDays(-25) },
  ]);
  const watch = (change: Partial<Extract<SignalSettings, { kind: 'technology_changed' }>>) =>
    preview(
      { workspaceId, sheetId },
      { kind: 'technology_changed', sheetId, technologies: ['zid'], change: 'started', ...change },
    );

  expect(await watch({})).toMatchObject({
    companyCount: 1,
    companies: [
      { domain: 'noor.example', facts: { technology: 'zid', change: 'started' }, heldFor: null },
    ],
    seen: { visits: 0, companies: 0, checked: 1 },
  });
  expect((await watch({ technologies: ['salla'] })).shutOut).toMatchObject({
    rule: 'technologies',
    relaxed: { settings: { technologies: ['zid'] } },
  });
  expect((await watch({ change: 'stopped' })).shutOut).toMatchObject({
    rule: 'change',
    relaxed: { settings: { change: 'any' } },
  });
});

test('knows nothing yet of the past of job posts, funding rounds and meetings', async () => {
  const world = await openSignalWorld(database);
  const { sheetId } = world;
  const watched: SignalSettings[] = [
    { kind: 'job_posted', sheetId, words: ['Buyer'], lookIn: 'title' },
    { kind: 'funding_raised', sheetId, amountFrom: null },
    { kind: 'meeting', change: 'any' },
  ];
  for (const settings of watched) {
    expect(await preview(world, settings)).toMatchObject({
      companyCount: 0,
      companies: [],
      shutOut: null,
      cost: { totalMicros: 0 },
    });
  }
});

test('previews no website or list of another workspace', async () => {
  const [own, other] = [await openSignalWorld(database), await openSignalWorld(database)];
  await visitAs(other, 'noor', 3);
  await indexWorkspaceChanges(database, { workspaceId: other.workspaceId });
  const ask = (settings: SignalSettings, change: Change = {}) =>
    previewSignal(database, {
      ...{ workspaceId: own.workspaceId, at: inDays(1) },
      signal: {
        ...{ sheetId: own.sheetId, restDays: 7, mostPerDay: 50, leaveOutSheetIds: [] },
        ...{ settings, actions: [], leaveOutCustomers: false, ...change },
      },
    });

  expect(await ask(pages(other))).toEqual({ status: 'site_missing' });
  const { sheetId } = other;
  expect(
    await ask({ kind: 'technology_changed', sheetId, technologies: ['zid'], change: 'any' }),
  ).toEqual({ status: 'list_missing' });
  await visitAs(own, 'noor', 3);
  expect(await ask(pages(own), { leaveOutSheetIds: [sheetId] })).toMatchObject({
    preview: { companyCount: 1, leftOutCount: 0 },
  });
});

test('shows no more companies than fit, and says how many there were', async () => {
  const world = await openSignalWorld(database);
  const count = mostPreviewCompanies + 5;
  for (let index = 0; index < count; index += 1) {
    await world.visit(randomUUID(), [sendForm(`sara@store${String(index)}.example`)]);
  }
  const settings: SignalSettings = { kind: 'form_sent', siteId: world.siteId, pathContains: '' };
  const previewed = await preview(world, settings, { mostPerDay: 1000 });
  expect(previewed.companyCount).toBe(count);
  expect(previewed.companies).toHaveLength(mostPreviewCompanies);
});
