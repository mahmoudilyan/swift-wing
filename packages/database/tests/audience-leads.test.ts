import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  addLeadsToDoNotContact,
  addToDoNotContact,
  createLeadList as createListOfLeads,
  readAudienceLeads,
} from '../src/index.ts';
import { audienceAdditions, sheetRows, sheets } from '../src/schema/index.ts';
import { createAudience } from './audience-fixture.ts';
import { describeCompany, saveCompanies, startCompanyBuild } from './company-build.ts';
import { createLeadList, createWorkspace } from './lead-list.ts';
import type { TestLead } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';
import { indexAll } from './read-by-field.ts';
import { takeFirst } from './take-first.ts';

const database = await openTestDatabase();
const fields = [
  'name',
  'company',
  'work_email',
  'phone',
  'country',
  'company_domain',
  'agreed_to_ads_on',
  'ads_agreement',
] as const;

const american = {
  ...({ kind: 'rule', id: 'us', field: 'country', operator: 'any_of' } as const),
  values: ['US'],
};
const saudi = { country: 'Saudi Arabia' };

function createList(workspaceId: string, leads: readonly TestLead[], name = 'Leads') {
  return createLeadList(database, { workspaceId, name, fields, leads });
}

type Options = Partial<Parameters<typeof readAudienceLeads>[1]>;

async function readAll(workspaceId: string, sheetId: string | null, options: Options = {}) {
  const found = [];
  let after: string | null = null;
  do {
    const page: Awaited<ReturnType<typeof readAudienceLeads>> = await readAudienceLeads(database, {
      workspaceId,
      sheetId,
      after,
      limit: 2,
      ...options,
    });
    found.push(...page.leads);
    after = page.next;
  } while (after !== null);
  return found;
}

const nameOf = ({ lead }: { lead: { name: string | null } }) => lead.name;

test('reads the live leads of a list and those added by workflows, once each', async () => {
  const workspaceId = await createWorkspace(database);
  const list = await createList(workspaceId, [{ name: 'A' }, { name: 'B' }, { name: 'C' }]);
  const other = await createList(workspaceId, [{ name: 'D' }, { name: 'E' }], 'Others');
  const { audienceId } = await createAudience(database, workspaceId, list.sheetId);
  const [first, second] = other.rowIds;
  await database.insert(audienceAdditions).values(
    [first, second, first, takeFirst(list.rowIds)].map((rowId = '') => ({
      audienceId,
      rowId,
      workflowId: randomUUID(),
    })),
  );
  await list.remove(1);

  const read = async () =>
    (await readAll(workspaceId, list.sheetId, { audienceId })).map(nameOf).toSorted();
  expect(await read()).toEqual(['A', 'C', 'D', 'E']);

  await other.remove(1);
  expect(await read()).toEqual(['A', 'C', 'D']);
  await database.update(sheets).set({ deletedAt: new Date() }).where(eq(sheets.id, other.sheetId));
  expect(await read()).toEqual(['A', 'C']);
  expect((await readAll(workspaceId, list.sheetId, { includesDeleted: true })).map(nameOf)).toEqual(
    ['A', 'B', 'C'],
  );
});

test('marks people who asked not to be contacted, in this workspace only', async () => {
  const workspaceId = await createWorkspace(database);
  const leads = [{ work_email: 'ada@kestrel.example' }, { work_email: 'tom@kestrel.example' }];
  const list = await createList(workspaceId, leads);
  const other = await createWorkspace(database);
  const theirs = await createList(other, leads);
  await addToDoNotContact(database, {
    workspaceId,
    leadKeys: [{ kind: 'email', key: 'ada@kestrel.example' }],
  });
  const read = async (id: string, sheetId: string) =>
    (await readAll(id, sheetId)).map(({ isOptedOut }) => isOptedOut);
  expect(await read(workspaceId, list.sheetId)).toEqual([true, false]);
  expect(await read(other, theirs.sheetId)).toEqual([false, false]);
});

async function markOrigins(rowId: string, origins: Record<string, string>) {
  await database.update(sheetRows).set({ origins }).where(eq(sheetRows.id, rowId));
}

test('tells where each detail came from, also a source nobody knows', async () => {
  const workspaceId = await createWorkspace(database);
  const ada = { name: 'Ada', work_email: 'ada@kestrel.example', country: 'Germany' };
  const list = await createList(workspaceId, [ada, ada]);
  const origins = { 1: 'people_search', 3: 'finder', 4: 'dialer', 5: 'store_website' };
  await markOrigins(takeFirst(list.rowIds), origins);

  const [found, own] = await readAll(workspaceId, list.sheetId);

  expect(found?.origins).toEqual({
    name: 'people_search',
    work_email: 'finder',
    country: 'store_website',
  });
  expect(own?.origins).toEqual({});
});

test('gives an agreement only with a checked day and a way', async () => {
  const workspaceId = await createWorkspace(database);
  const how = 'Tick box in our plugin';
  const list = await createList(workspaceId, [
    { name: 'A', agreed_to_ads_on: '3 April 2026', ads_agreement: how },
    { name: 'B', agreed_to_ads_on: '03/04/2026', ads_agreement: how },
    { name: 'C', agreed_to_ads_on: '2026-04-03', ads_agreement: 'yes' },
    { name: 'D', agreed_to_ads_on: '2026-04-03' },
    { name: 'E', agreed_to_ads_on: '2999-01-01', ads_agreement: how },
  ]);
  const read = await readAll(workspaceId, list.sheetId);
  expect(read.map(({ agreement }) => agreement)).toEqual([
    { on: '2026-04-03', how },
    ...[null, null, null, null],
  ]);
});

test('reads each phone at home in the country of its lead', async () => {
  const workspaceId = await createWorkspace(database);
  const list = await createList(workspaceId, [
    { phone: '050 000 0101', country: 'السعودية' },
    { phone: '050 000 0101' },
    { phone: '00966500000101', country: 'United States' },
    { name: 'Nobody' },
  ]);
  const read = await readAll(workspaceId, list.sheetId);
  expect(read.map(({ phone }) => phone)).toMatchObject([
    { e164: '+966500000101', countries: ['SA'] },
    { e164: null },
    { e164: '+966500000101', countries: ['SA'] },
    null,
  ]);
});

test('a blocked phone blocks the phone of a colleague, and a lead with nothing else', async () => {
  const workspaceId = await createWorkspace(database);
  const phone = '+966500000101';
  const ada = { name: 'Ada Lane', company: 'Acme', work_email: 'ada@acme.example', phone };
  const list = await createList(workspaceId, [
    ada,
    { ...ada, name: 'Bob Lane', work_email: 'bob@acme.example', phone: '0500000101', ...saudi },
    { phone: '00966500000101' },
    { name: 'Ada', phone },
    { name: 'Cleo', phone: '+966500000109' },
  ]);
  const block = (...rowIds: string[]) =>
    addLeadsToDoNotContact(database, { workspaceId, sheetId: list.sheetId, rowIds });
  const read = async () =>
    (await readAll(workspaceId, list.sheetId)).map(({ isOptedOut, isPhoneBlocked }) => [
      isOptedOut,
      isPhoneBlocked,
    ]);
  expect(await read()).toEqual(Array.from({ length: 5 }, () => [false, false]));

  await block(takeFirst(list.rowIds.slice(3)));

  expect(await read()).toEqual([
    [false, true],
    [false, true],
    [true, true],
    [true, true],
    [false, false],
  ]);
  await block(takeFirst(list.rowIds));
  expect((await read()).map(([isOptedOut]) => isOptedOut)).toEqual([
    true,
    false,
    true,
    true,
    false,
  ]);
});

test('knows a person on do not contact in every spelling of their email', async () => {
  const workspaceId = await createWorkspace(database);
  const list = await createList(workspaceId, [
    { work_email: 'A.da+shop@gmail.com' },
    { work_email: 'ada@googlemail.com' },
    { work_email: 'tom @kestrel.example' },
    { work_email: 'a.da@kestrel.example' },
  ]);
  for (const key of ['ad.a@gmail.com', 'tom@kestrel.example', 'ada@kestrel.example']) {
    await addToDoNotContact(database, { workspaceId, leadKeys: [{ kind: 'email', key }] });
  }
  const read = await readAll(workspaceId, list.sheetId);
  expect(read.map(({ isOptedOut }) => isOptedOut)).toEqual([true, false, true, false]);
});

test('blocks the name of somebody who shares it with a person on do not contact', async () => {
  const workspaceId = await createWorkspace(database);
  const names = { name: 'Ada Lane', company: 'Acme' };
  const list = await createList(workspaceId, [
    { ...names, work_email: 'one@acme.example' },
    { ...names, work_email: 'two@acme.example' },
    { name: 'Bob Lane', company: 'Acme', work_email: 'bob@acme.example' },
  ]);
  const [rowId = ''] = list.rowIds;
  await addLeadsToDoNotContact(database, { workspaceId, sheetId: list.sheetId, rowIds: [rowId] });
  const read = await readAll(workspaceId, list.sheetId);
  expect(read.map(({ isOptedOut, isNameBlocked }) => [isOptedOut, isNameBlocked])).toEqual([
    [true, true],
    [false, true],
    [false, false],
  ]);
});

test.each([true, false])(
  'a list made from leads names the countries of the other leads of each person (live: %s)',
  async (isLive) => {
    const workspaceId = await createWorkspace(database);
    const ada = { work_email: 'ada@kestrel.example', country: 'United States' };
    const bob = { work_email: 'bob@kestrel.example', country: 'United States' };
    await createList(workspaceId, [ada, bob]);
    const other = await createList(workspaceId, [
      { work_email: ada.work_email, ...saudi, phone: '050 000 0101', company_domain: 'shop.eg' },
      { work_email: ada.work_email, country: 'Narnia', phone: '+49 30 123456' },
    ]);
    const stranger = await createWorkspace(database);
    await createList(stranger, [{ work_email: bob.work_email, country: 'Egypt' }]);
    await indexAll(database);
    const saved = await createListOfLeads(database, {
      ...{ workspaceId, requestId: randomUUID(), name: 'Americans', isLive },
      rules: {
        ...({ kind: 'group', id: 'all', match: 'all' } as const),
        rules: [american],
      },
    });
    const savedId = 'listId' in saved ? saved.listId : '';
    await indexAll(database);

    const read = async (sheetId: string) =>
      new Map(
        (await readAll(workspaceId, sheetId)).map(({ lead, other: others }) => [
          lead.work_email,
          {
            countries: others.countries.filter((country) => country !== 'US').toSorted(),
            websites: others.websites,
          },
        ]),
      );
    const nothing = { countries: [], websites: [] };
    const found = await read(savedId);
    expect(found.size).toBe(2);
    expect(found.get(ada.work_email)).toEqual({ countries: ['DE', 'SA'], websites: ['shop.eg'] });
    expect(found.get(bob.work_email)).toEqual(nothing);
    expect([...(await read(other.sheetId)).values()]).toEqual([nothing]);
  },
);

test('takes every detail of a store for a found one', async () => {
  const workspaceId = await createWorkspace(database);
  const own = await createList(workspaceId, [{ name: 'A', work_email: 'a@kestrel.example' }]);
  const { buildId } = await startCompanyBuild(database, {
    workspaceId,
    destination: { listId: own.sheetId },
    leaveOutKnown: false,
  });
  await saveCompanies(database, buildId, [describeCompany(1)], { isLast: true });

  const found = await readAll(workspaceId, own.sheetId);

  expect(found.map(({ origins }) => Object.keys(origins).toSorted())).toEqual([
    [],
    ['country', 'phone', 'work_email'],
  ]);
});
