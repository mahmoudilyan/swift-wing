import { readCompanyPagePrice } from '@swift-wing/enrichment';
import { and, eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  addLeadsToDoNotContact,
  addToDoNotContact,
  cancelListBuild,
  deleteList,
  findCredits,
  findListBuild,
  findNextSource,
  leaveOutCompanies,
  readListBuild,
  readSearchBudgetMicros,
  saveCheckedCompanies,
  saveFoundCompanies,
  startListBuild,
  stopListBuild,
} from '../src/index.ts';
import { indexWorkspaceChanges } from '../src/queries/index-changes.ts';
import { listColumns } from '../src/queries/list-columns.ts';
import { events, leads, sheetColumns, sheetRows, sheets } from '../src/schema/index.ts';
import {
  describeCompanies,
  describeCompany,
  describeCompanyBuild,
  describeSource,
  describeUsable,
  saveCompanies,
  saveFound,
  startCompanyBuild,
} from './company-build.ts';
import { createLeadList, createWorkspace, listRowsByField } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';
import { readBuildMoney } from './people-build.ts';

const database = await openTestDatabase();

async function listDomains(sheetId: string) {
  return (await listRowsByField(database, sheetId)).map(({ company_domain: domain }) => domain);
}

test('fills a list with stores, and charges two credits for each one it added', async () => {
  const workspaceId = await createWorkspace(database, 1_000_000);
  const { buildId, listId } = await startCompanyBuild(database, { workspaceId, companyCount: 5 });
  expect(await readBuildMoney(database, workspaceId, buildId)).toMatchObject({
    build: [0, 10_000],
    month: [0, 10_000],
  });

  expect(await saveCompanies(database, buildId, describeCompanies(1, 3))).toBe('running');
  expect(await readListBuild(database, buildId)).toMatchObject({
    sources: [{ cursor: 'next', page: 2, isDone: false }],
  });
  expect(await saveCompanies(database, buildId, describeCompanies(3, 9))).toBe('finished');

  expect(await readBuildMoney(database, workspaceId, buildId)).toEqual({
    status: 'finished',
    addedCount: 5,
    build: [10_000, 0],
    month: [10_000, 0],
  });
  const rows = await listRowsByField(database, listId);
  expect(rows.map(({ company }) => company)).toEqual([1, 2, 3, 4, 5].map((n) => `متجر ${n}`));
  expect(rows[0]).toEqual({
    company: 'متجر 1',
    company_domain: 'shop-1.example',
    country: 'Saudi Arabia',
    work_email: 'sales@shop-1.example',
    phone: '+966500000101',
    Uses: 'Salla, Tabby',
    Checked: '2026-12-15',
    WhatsApp: '+966500000102',
  });
  const [list] = await database.select().from(sheets).where(eq(sheets.id, listId));
  expect(list).toMatchObject({ source: 'technology', rules: null });
  expect(await database.$count(leads, eq(leads.sheetId, listId))).toBe(5);
  expect(
    await database.$count(
      sheetRows,
      and(eq(sheetRows.sheetId, listId), sheetRows.hasFoundContacts),
    ),
  ).toBe(5);
  expect(await database.$count(events, eq(events.sheetId, listId))).toBeGreaterThan(0);
});

test('tells what it left out, page by page', async () => {
  const workspaceId = await createWorkspace(database);
  const { buildId, listId } = await startCompanyBuild(database, { workspaceId, companyCount: 50 });
  const unread = describeCompany(3, { checkedOn: null, countryCode: null, email: null });
  const kinds = ['gone', 'gone', 'outside', 'unfit', 'changed', 'unchecked'] as const;
  const lost = kinds.map((kind, index) => ({
    ...{ kind, network: null },
    domain: `lost-${String(index)}.example`,
  }));
  const counts = { outsideCount: 2, knownCount: 1 };

  const domains = [1, 2, 3].map((number) => `shop-${String(number)}.example`);
  await saveFound(database, buildId, [...domains, ...lost.map(({ domain }) => domain)], counts);
  await saveCheckedCompanies(database, {
    ...{ buildId, at: new Date(), left: [], waiting: null },
    results: [...lost, ...describeUsable([unread, ...describeCompanies(1, 2)])],
  });
  await saveCompanies(database, buildId, describeCompanies(1, 2), { ...counts, isLast: true });

  const build = await findListBuild(database, { workspaceId, sheetId: listId });
  expect(Date.parse(build?.finishedAt ?? '')).not.toBeNaN();
  expect(build).toEqual({
    status: 'finished',
    addedCount: 3,
    requestedCount: 50,
    finishedAt: build?.finishedAt,
    companies: {
      checkedCount: 10,
      goneCount: 2,
      outsideCount: 5,
      knownCount: 4,
      unfitCount: 1,
      unconfirmedCount: 1,
      changedCount: 1,
      uncheckedCount: 1,
      endedEarly: false,
      waiting: null,
    },
  });
  expect((await listRowsByField(database, listId))[2]).toEqual({
    company: 'متجر 3',
    company_domain: 'shop-3.example',
    phone: '+966500000101',
    Uses: 'Salla, Tabby',
    Checked: 'Not confirmed',
    WhatsApp: '+966500000102',
  });
});

test('saves a page and its checks once, however many at a time they are sent', async () => {
  const workspaceId = await createWorkspace(database);
  const { buildId, listId } = await startCompanyBuild(database, { workspaceId });
  const companies = describeCompanies(1, 10);
  const page = {
    ...{ buildId, branch: 0, page: 1, isLast: false },
    companies: companies.map(({ domain }) => describeSource(domain)),
    ...{ outsideCount: 1, knownCount: 0, cursor: 'next', costMicros: 24_000 },
  };
  const checked = {
    ...{ buildId, at: new Date(), left: [], waiting: null },
    results: describeUsable(companies),
  };

  await Promise.all([1, 2, 3, 4].map(() => saveFoundCompanies(database, page)));
  await Promise.all([1, 2, 3, 4].map(() => saveCheckedCompanies(database, checked)));

  expect(await listDomains(listId)).toHaveLength(10);
  expect(await readBuildMoney(database, workspaceId, buildId)).toMatchObject({
    build: [20_000, 180_000],
    month: [20_000, 180_000],
  });
  expect(await findCredits(database, { workspaceId, month: '2026-12-01' })).toMatchObject({
    searchSpentMicros: 0,
    companySpentMicros: 20_000,
  });
  expect(
    (await findListBuild(database, { workspaceId, sheetId: listId }))?.companies,
  ).toMatchObject({ checkedCount: 10, knownCount: 0, outsideCount: 1 });
});

test('keeps stores on one platform apart, and one store with two addresses together', async () => {
  const workspaceId = await createWorkspace(database);
  const { buildId, listId } = await startCompanyBuild(database, { workspaceId });
  const domains = ['shop-a.zid.store', 'shop-b.zid.store', 'www.shop-a.zid.store', 'one.example'];

  await saveCompanies(
    database,
    buildId,
    domains.map((domain) => describeCompany(1, { domain, email: null })),
  );
  await saveCompanies(database, buildId, [describeCompany(1, { domain: 'WWW.one.example' })]);

  expect(await listDomains(listId)).toEqual([
    'shop-a.zid.store',
    'shop-b.zid.store',
    'one.example',
  ]);
});

test('leaves out known companies and those who asked not to be contacted, as ticked', async () => {
  const workspaceId = await createWorkspace(database);
  await createLeadList(database, {
    workspaceId,
    fields: ['name', 'company_domain'],
    leads: [{ name: 'Ada', company_domain: 'https://www.shop-1.example/about' }],
  });
  await indexWorkspaceChanges(database, { workspaceId });
  await addToDoNotContact(database, {
    workspaceId,
    leadKeys: [{ kind: 'company_domain', key: 'shop-2.example' }],
  });
  await addToDoNotContact(database, {
    workspaceId,
    leadKeys: [{ kind: 'email', key: 'sales@shop-3.example' }],
  });
  async function build(leaveOutKnown: boolean, leaveOutDoNotContact: boolean) {
    const choice = { workspaceId, leaveOutKnown, leaveOutDoNotContact };
    const { buildId, listId } = await startCompanyBuild(database, choice);
    const companies = describeCompanies(1, 4);
    const open = await leaveOutCompanies(database, { ...choice, sheetId: listId }, companies);
    await saveCompanies(database, buildId, companies, { isLast: true });
    const domains = await listDomains(listId);
    expect(open.map(({ domain }) => domain)).toEqual(domains);
    await deleteList(database, { workspaceId, sheetId: listId });
    await indexWorkspaceChanges(database, { workspaceId });
    return domains.map((domain) => domain?.slice(5, 6)).join('');
  }

  expect(await build(true, true)).toBe('4');
  expect(await build(false, true)).toBe('14');
  expect(await build(true, false)).toBe('234');
  expect(await build(false, false)).toBe('1234');
});

test('a store marked as do not contact does not come back with another email', async () => {
  const workspaceId = await createWorkspace(database);
  const { buildId, listId } = await startCompanyBuild(database, { workspaceId });
  await saveCompanies(database, buildId, describeCompanies(1, 2), { isLast: true });
  const [row] = await database
    .select({ id: sheetRows.id })
    .from(sheetRows)
    .where(eq(sheetRows.sheetId, listId))
    .orderBy(sheetRows.position);
  await addLeadsToDoNotContact(database, {
    workspaceId,
    sheetId: listId,
    rowIds: [row?.id ?? ''],
  });
  const second = await startCompanyBuild(database, { workspaceId, leaveOutKnown: false });

  await saveCompanies(database, second.buildId, [
    describeCompany(1, { email: 'other@shop-1.example' }),
    describeCompany(2),
  ]);

  expect(await listDomains(second.listId)).toEqual(['shop-2.example']);
});

test('adds stores to an existing list without repeating a store or a column', async () => {
  const workspaceId = await createWorkspace(database);
  const { sheetId } = await createLeadList(database, {
    workspaceId,
    fields: ['company', 'company_domain'],
    leads: [{ company: 'One', company_domain: 'shop-1.example' }],
  });
  await indexWorkspaceChanges(database, { workspaceId });
  const start = () =>
    startCompanyBuild(database, {
      workspaceId,
      destination: { listId: sheetId },
      leaveOutKnown: false,
    });
  const first = await start();
  await saveCompanies(database, first.buildId, describeCompanies(1, 2), { isLast: true });
  await database
    .update(sheetColumns)
    .set({ deletedAt: new Date() })
    .where(and(eq(sheetColumns.sheetId, sheetId), eq(sheetColumns.name, 'WhatsApp')));
  const second = await start();
  await database
    .update(sheetColumns)
    .set({ deletedAt: new Date() })
    .where(and(eq(sheetColumns.sheetId, sheetId), eq(sheetColumns.name, 'Instagram')));
  await saveCompanies(database, second.buildId, describeCompanies(2, 3), { isLast: true });

  expect(await listDomains(sheetId)).toEqual([
    'shop-1.example',
    'shop-2.example',
    'shop-3.example',
  ]);
  const names = (await listColumns(database, sheetId)).map(({ name }) => name);
  expect(names).toEqual([
    'company',
    'company_domain',
    'Country',
    'Work email',
    'Phone',
    'Uses',
    'Checked',
    'WhatsApp',
  ]);
});

test('two builds that find the same stores at once add and charge each store once', async () => {
  const workspaceId = await createWorkspace(database);
  const builds = await Promise.all(
    ['Stores', 'More stores'].map((name) =>
      startCompanyBuild(database, { workspaceId, destination: { name } }),
    ),
  );

  await Promise.all(
    builds.map(({ buildId }) =>
      saveCompanies(database, buildId, describeCompanies(1, 20), { isLast: true }),
    ),
  );

  const domains = await Promise.all(builds.map(({ listId }) => listDomains(listId)));
  expect(domains.flat().toSorted()).toEqual(
    describeCompanies(1, 20)
      .map(({ domain }) => domain)
      .toSorted(),
  );
  const [build] = builds;
  expect(await readBuildMoney(database, workspaceId, build?.buildId ?? '')).toMatchObject({
    month: [40_000, 0],
  });
});

test('answers a double press with one build, and refuses what cannot be paid', async () => {
  const workspaceId = await createWorkspace(database, 200_000);
  const request = describeCompanyBuild({ workspaceId });
  const results = await Promise.all([1, 2, 3].map(() => startListBuild(database, request)));

  expect(new Set(results.map((result) => JSON.stringify(result))).size).toBe(1);
  expect(await database.$count(sheets, eq(sheets.workspaceId, workspaceId))).toBe(1);
  expect(
    await startListBuild(database, describeCompanyBuild({ workspaceId, companyCount: 1 })),
  ).toEqual({ status: 'not_enough_credits', leftMicros: 0 });
});

test('keeps and charges what was added when the source breaks off', async () => {
  const workspaceId = await createWorkspace(database);
  const { buildId, listId } = await startCompanyBuild(database, { workspaceId });
  await saveCompanies(database, buildId, describeCompanies(1, 10));

  expect(await stopListBuild(database, buildId)).toBe('failed');
  expect(await saveCompanies(database, buildId, describeCompanies(11, 20))).toBe('failed');

  expect(await readBuildMoney(database, workspaceId, buildId)).toEqual({
    status: 'failed',
    addedCount: 10,
    build: [20_000, 0],
    month: [20_000, 0],
  });
  expect(await listDomains(listId)).toHaveLength(10);
});

test('gives the credits back when the list is deleted while a page is saved', async () => {
  const workspaceId = await createWorkspace(database);
  const { buildId, listId } = await startCompanyBuild(database, { workspaceId });

  await Promise.all([
    deleteList(database, { workspaceId, sheetId: listId }),
    saveCompanies(database, buildId, describeCompanies(1, 10)),
  ]);

  const money = await readBuildMoney(database, workspaceId, buildId);
  expect(money).toMatchObject({ status: 'cancelled' });
  expect(money.build).toEqual([money.addedCount * 2000, 0]);
  expect(money.month).toEqual(money.build);
});

test('stops reading when too little of what it reads can be used', async () => {
  const workspaceId = await createWorkspace(database);
  const { buildId, listId } = await startCompanyBuild(database, {
    ...{ workspaceId, companyCount: 5000 },
  });
  for (let page = 1; page < 10; page += 1) {
    expect(await saveCompanies(database, buildId, [])).toBe('running');
  }
  expect(await saveCompanies(database, buildId, [])).toBe('finished');
  expect(await listDomains(listId)).toEqual([]);
  const ended = await findListBuild(database, { workspaceId, sheetId: listId });
  expect(ended?.companies?.endedEarly).toBe(true);
});

test.each([
  [{ requestedCount: 1, addedCount: 0, knownCount: 0 }, 1_320_000],
  [{ requestedCount: 1, addedCount: 0, knownCount: 100 }, 1_326_600],
  [{ requestedCount: 1000, addedCount: 20, knownCount: 0 }, 1_452_000],
  [{ requestedCount: 1000, addedCount: 900, knownCount: 0 }, 7_260_000],
  [{ requestedCount: 1000, addedCount: 0, knownCount: 12_000 }, 7_920_000],
])('spends as much on a search as %j is worth', (build, micros) => {
  expect(readSearchBudgetMicros(build)).toBe(micros);
});

test.each([1, 25, 100])(
  'an order of %i that finds nothing costs no more than 10 full pages',
  async (n) => {
    const workspaceId = await createWorkspace(database);
    const { buildId } = await startCompanyBuild(database, { workspaceId, companyCount: n });
    let costMicros = 0;
    let status: Awaited<ReturnType<typeof saveFound>> = 'running';
    while (status === 'running') {
      const { sources = [] } = (await readListBuild(database, buildId)) ?? {};
      costMicros += readCompanyPagePrice(findNextSource(sources)?.pageSize ?? 0);
      status = await saveFound(database, buildId, []);
    }

    expect(status).toBe('finished');
    expect(costMicros).toBeGreaterThanOrEqual(1_320_000);
    expect(costMicros).toBeLessThan(1_320_000 + 132_000);
  },
);

test('reads the chosen tools in turn, and goes on with one when the other has no more', async () => {
  const workspaceId = await createWorkspace(database);
  const { query } = describeCompanyBuild({ workspaceId });
  const { buildId } = await startCompanyBuild(database, {
    ...{ workspaceId, companyCount: 1000 },
    query: { ...query, technologies: ['salla', 'zid'] },
  });
  const readNext = async () => {
    const { sources = [] } = (await readListBuild(database, buildId)) ?? {};
    const { branch, page, cursor } = findNextSource(sources) ?? {};
    return [branch, page, cursor];
  };

  expect(await readNext()).toEqual([0, 1, null]);
  await saveFound(database, buildId, [], { cursor: 'salla-2' });
  expect(await readNext()).toEqual([1, 1, null]);
  await saveFound(database, buildId, [], { cursor: 'zid-2' });
  expect(await readNext()).toEqual([0, 2, 'salla-2']);
  await saveFound(database, buildId, [], { isLast: true });
  expect(await readNext()).toEqual([1, 2, 'zid-2']);
  await saveFound(database, buildId, [], { cursor: 'zid-3' });
  expect(await readNext()).toEqual([1, 3, 'zid-3']);
  expect(await saveFound(database, buildId, [], { isLast: true })).toBe('finished');
});

const minuteMs = 60_000;

test('waits with the stores that are left, and ends after a day of refusals', async () => {
  const workspaceId = await createWorkspace(database);
  const { buildId, listId } = await startCompanyBuild(database, { workspaceId });
  const startedAt = new Date();
  const later = (minutes: number) => new Date(startedAt.getTime() + minutes * minuteMs);
  const companies = describeCompanies(1, 3);
  await saveFound(
    database,
    buildId,
    companies.map(({ domain }) => domain),
    { isLast: true },
  );
  const left = [2, 3].map((number) => ({
    ...{ domain: `shop-${String(number)}.example`, network: 'salla' },
    refusals: number === 2 ? 1 : 0,
  }));
  const save = (minutes: number, results = describeUsable([])) =>
    saveCheckedCompanies(database, {
      ...{ buildId, results, left, at: later(minutes) },
      waiting: { network: 'salla', until: later(minutes + 60) },
    });

  expect(await save(0, describeUsable(companies.slice(0, 1)))).toBe('running');
  const waiting = await findListBuild(database, { workspaceId, sheetId: listId });
  expect(waiting?.companies?.waiting).toEqual({
    platform: 'Salla',
    until: later(60).toISOString(),
  });
  const { pending } = (await readListBuild(database, buildId)) ?? {};
  expect(pending?.map(({ company, refusals }) => [company.domain, refusals])).toEqual([
    ['shop-3.example', 0],
    ['shop-2.example', 1],
  ]);

  expect(await save(23 * 60)).toBe('running');
  expect(await save(24 * 60)).toBe('finished');

  const ended = await findListBuild(database, { workspaceId, sheetId: listId });
  expect(ended?.companies).toMatchObject({
    ...{ uncheckedCount: 2, checkedCount: 1 },
    ...{ endedEarly: false, waiting: null },
  });
  expect(await readBuildMoney(database, workspaceId, buildId)).toEqual({
    ...{ status: 'finished', addedCount: 1 },
    ...{ build: [2000, 0], month: [2000, 0] },
  });
});

test('counts the day of refusals anew once the platform answers again', async () => {
  const workspaceId = await createWorkspace(database);
  const { buildId } = await startCompanyBuild(database, { workspaceId });
  const companies = describeCompanies(1, 3);
  await saveFound(
    database,
    buildId,
    companies.map(({ domain }) => domain),
    { isLast: true },
  );
  const at = (hours: number) => new Date(Date.now() + hours * 60 * minuteMs);
  const save = (hours: number, results = describeUsable([])) =>
    saveCheckedCompanies(database, {
      ...{ buildId, results, left: [], at: at(hours) },
      waiting: { network: 'salla', until: at(hours + 1) },
    });

  expect(await save(0)).toBe('running');
  expect(await save(20, describeUsable(companies.slice(0, 1)))).toBe('running');
  expect(await save(30)).toBe('running');
  expect(await save(44)).toBe('finished');
});

test('stops at once while it waits, and gives the credits back', async () => {
  const workspaceId = await createWorkspace(database);
  const { buildId, listId } = await startCompanyBuild(database, { workspaceId });
  await saveFound(database, buildId, ['shop-1.example']);
  await saveCheckedCompanies(database, {
    ...{ buildId, at: new Date(), results: [], left: [] },
    waiting: { network: 'salla', until: new Date(Date.now() + 60 * minuteMs) },
  });
  const list = { workspaceId, sheetId: listId };

  expect(
    await cancelListBuild(database, { ...list, workspaceId: await createWorkspace(database) }),
  ).toBe(false);
  expect(await cancelListBuild(database, list)).toBe(true);

  expect(await readBuildMoney(database, workspaceId, buildId)).toEqual({
    ...{ status: 'cancelled', addedCount: 0 },
    ...{ build: [0, 0], month: [0, 0] },
  });
  expect(
    await saveCheckedCompanies(database, {
      ...{ buildId, at: new Date(), left: [], waiting: null },
      results: describeUsable(describeCompanies(1, 1)),
    }),
  ).toBe('cancelled');
  expect(await listDomains(listId)).toEqual([]);
});

test.each([
  { leaveOutKnown: false, isSameList: true, added: 1 },
  { leaveOutKnown: true, isSameList: false, added: 1 },
  { leaveOutKnown: false, isSameList: false, added: 2 },
])(
  'does not add or charge a store somebody imported a moment ago (%j)',
  async ({ added, isSameList, leaveOutKnown }) => {
    const workspaceId = await createWorkspace(database);
    const { sheetId } = await createLeadList(database, {
      workspaceId,
      fields: ['company', 'company_domain'],
      leads: [{ company: 'One', company_domain: 'https://www.shop-1.example/ar' }],
    });
    const { buildId } = await startCompanyBuild(database, {
      workspaceId,
      leaveOutKnown,
      ...(isSameList ? { destination: { listId: sheetId } } : {}),
    });
    await saveCompanies(database, buildId, describeCompanies(1, 2), { isLast: true });

    expect(await readBuildMoney(database, workspaceId, buildId)).toMatchObject({
      addedCount: added,
      build: [added * 2000, 0],
    });
  },
);
