import { and, eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  addLeadsToDoNotContact,
  addToDoNotContact,
  countReadablePages,
  deleteList,
  findListBuild,
  leaveOutCompanies,
  readListBuild,
  saveCompanyPage,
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
  saveCompanies,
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
  expect(await readListBuild(database, buildId)).toMatchObject({ cursor: 'next', page: 2 });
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
  const counts = {
    checkedCount: 10,
    goneCount: 3,
    outsideCount: 2,
    knownCount: 1,
    unfitCount: 4,
  };
  const unread = describeCompany(3, { checkedOn: null, countryCode: null, email: null });

  await saveCompanies(database, buildId, [...describeCompanies(1, 2), unread], { counts });
  await saveCompanies(database, buildId, describeCompanies(1, 2), { counts, isLast: true });

  const build = await findListBuild(database, { workspaceId, sheetId: listId });
  expect(Date.parse(build?.finishedAt ?? '')).not.toBeNaN();
  expect(build).toEqual({
    status: 'finished',
    addedCount: 3,
    requestedCount: 50,
    finishedAt: build?.finishedAt,
    companies: {
      checkedCount: 20,
      goneCount: 6,
      outsideCount: 4,
      knownCount: 4,
      unfitCount: 8,
      unconfirmedCount: 1,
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

test('saves a page once, however many at a time it is sent', async () => {
  const workspaceId = await createWorkspace(database);
  const { buildId, listId } = await startCompanyBuild(database, { workspaceId });
  const page = {
    buildId,
    branch: 0,
    page: 1,
    branchCount: 1,
    companies: describeCompanies(1, 10),
    counts: { checkedCount: 10, goneCount: 0, outsideCount: 0, knownCount: 0, unfitCount: 0 },
    cursor: 'next',
    costMicros: 24_000,
    isLast: false,
  };

  await Promise.all([1, 2, 3, 4].map(() => saveCompanyPage(database, page)));

  expect(await listDomains(listId)).toHaveLength(10);
  expect(await readBuildMoney(database, workspaceId, buildId)).toMatchObject({
    build: [20_000, 180_000],
    month: [20_000, 180_000],
  });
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
  const { buildId } = await startCompanyBuild(database, { workspaceId, companyCount: 1 });
  const mostPages = countReadablePages(1);
  expect(mostPages).toBe(11);
  for (let page = 1; page < mostPages; page += 1) {
    expect(await saveCompanies(database, buildId, [])).toBe('running');
  }
  expect(await saveCompanies(database, buildId, [])).toBe('finished');
  expect(countReadablePages(50_000)).toBe(2510);
});
