import { randomUUID } from 'node:crypto';
import { findCountryCode } from '@swift-wing/shared';
import { eq, sql } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  addLeadsToDoNotContact,
  addToDoNotContact,
  createLeadList as createListOfLeads,
  deleteList,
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
  'linkedin_url',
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

function readAll(workspaceId: string, sheetId: string | null, options: Options = {}) {
  return readAudienceLeads(database, { workspaceId, sheetId, limit: 2, ...options });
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
    { work_email: 'adb@googlemail.com' },
    { work_email: 'tom @kestrel.example' },
    { work_email: 'a.da@kestrel.example' },
  ]);
  for (const key of ['ad.a@gmail.com', 'tom@kestrel.example', 'ada@kestrel.example']) {
    await addToDoNotContact(database, { workspaceId, leadKeys: [{ kind: 'email', key }] });
  }
  const read = await readAll(workspaceId, list.sheetId);
  expect(read.map(({ isOptedOut }) => isOptedOut)).toEqual([true, true, false, true, false]);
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

const ada = { name: 'Ada Lane', company: 'Acme', linkedin_url: 'linkedin.com/in/ada' };
const tim = { company: 'Acme', work_email: 'tim @k.example', phone: '+12127365001' };

async function blockFirst(
  workspaceId: string,
  { sheetId, rowIds }: { sheetId: string; rowIds: string[] },
) {
  const blocked = await addLeadsToDoNotContact(database, {
    ...{ workspaceId, sheetId },
    rowIds: [takeFirst(rowIds)],
  });
  expect(blocked).toBe(1);
}

async function readBlocks(workspaceId: string, sheetId: string) {
  const read = await readAll(workspaceId, sheetId);
  return read.map(({ isNameBlocked, isOptedOut }) => ({ isNameBlocked, isOptedOut }));
}

test.each([tim, { ...tim, name: 'Tim Smith' }])(
  'a lead blocked with a space inside its email blocks the clean email too',
  async (blocked) => {
    const workspaceId = await createWorkspace(database);
    const list = await createList(workspaceId, [
      blocked,
      { name: 'Timothy Smith', company: 'Acme', work_email: 'tim@k.example' },
      { work_email: 't.im@k.example' },
    ]);
    await blockFirst(workspaceId, list);

    const read = await readBlocks(workspaceId, list.sheetId);

    expect(read.map(({ isOptedOut }) => isOptedOut)).toEqual([true, true, false]);
  },
);

test('knows every lead of a person on do not contact, also by what other leads say', async () => {
  const workspaceId = await createWorkspace(database);
  const older = await createList(workspaceId, [{ ...ada, company: '' }]);
  await blockFirst(workspaceId, older);
  await createList(workspaceId, [{ ...ada, work_email: 'ada@k.example' }], 'With a company');
  const list = await createList(
    workspaceId,
    [
      { name: 'Ada Lane', company: 'Acme' },
      { name: 'ada lane', company: 'Acme Inc.', work_email: 'another@k.example' },
      { name: 'A. Lane', work_email: 'ada @k.example' },
      { name: 'Bob Lane', company: 'Acme' },
    ],
    'New',
  );
  await indexAll(database);

  expect(await readBlocks(workspaceId, list.sheetId)).toEqual([
    { isNameBlocked: true, isOptedOut: true },
    { isNameBlocked: true, isOptedOut: false },
    expect.objectContaining({ isOptedOut: true }),
    { isNameBlocked: false, isOptedOut: false },
  ]);

  const stranger = await createWorkspace(database);
  const theirs = await createList(stranger, [ada]);
  await addToDoNotContact(database, {
    workspaceId: stranger,
    leadKeys: [{ kind: 'email', key: 'x@k.example' }],
  });
  await indexAll(database);
  expect(await readBlocks(stranger, theirs.sheetId)).toEqual([
    { isNameBlocked: false, isOptedOut: false },
  ]);
});

test('knows a lead that is not indexed yet by the other details of a blocked person', async () => {
  const workspaceId = await createWorkspace(database);
  const known = { ...ada, work_email: 'ad.a@gmail.com' };
  await createList(workspaceId, [known]);
  await indexAll(database);
  await addToDoNotContact(database, {
    workspaceId,
    leadKeys: [{ kind: 'linkedin', key: 'ada' }],
  });
  const list = await createList(workspaceId, [
    { work_email: 'ada@googlemail.com' },
    { name: 'Ada Lane', company: 'Acme', work_email: 'two@k.example' },
    { work_email: 'bob@k.example' },
  ]);

  expect(await readBlocks(workspaceId, list.sheetId)).toEqual([
    { isNameBlocked: false, isOptedOut: true },
    { isNameBlocked: true, isOptedOut: false },
    { isNameBlocked: false, isOptedOut: false },
  ]);
});

test('knows a lead that is not indexed yet and has no email by the name of a blocked person', async () => {
  const workspaceId = await createWorkspace(database);
  const names = { name: 'Ada Lane', company: 'Acme' };
  await createList(workspaceId, [
    { ...names, work_email: 'ada@k.example', company_domain: 'acme.example' },
  ]);
  await indexAll(database);
  await addToDoNotContact(database, {
    workspaceId,
    leadKeys: [{ kind: 'email', key: 'ada@k.example' }],
  });
  const phone = '+12127365000';
  const list = await createList(workspaceId, [
    { ...names, phone },
    { name: 'ada lane', company_domain: 'www.acme.example', phone },
    { ...names, phone, work_email: 'none' },
    { ...names, phone, linkedin_url: 'linkedin.com/in/ada' },
    { ...names, phone, work_email: 'two@k.example' },
    { ...names, phone, company: 'Birch' },
  ]);
  const before = await readBlocks(workspaceId, list.sheetId);

  expect(before).toEqual([
    ...Array.from({ length: 4 }, () => ({ isNameBlocked: true, isOptedOut: true })),
    { isNameBlocked: true, isOptedOut: false },
    { isNameBlocked: false, isOptedOut: false },
  ]);
  await indexAll(database);
  expect(await readBlocks(workspaceId, list.sheetId)).toEqual(before);
});

test.each([true, false])(
  'a list made from leads names the places of the other leads of each person (live: %s)',
  async (isLive) => {
    const workspaceId = await createWorkspace(database);
    const states = { country: 'United States' };
    const [first, none, guess, alone] = ['first', 'none', 'guess', 'alone'].map((name) => ({
      work_email: `${name}@kestrel.example`,
    }));
    await createList(
      workspaceId,
      [first, none, guess, alone].map((lead) => ({ ...lead, ...states })),
    );
    const other = await createList(workspaceId, [
      { ...guess, ...states },
      { ...first, ...saudi, phone: '050 000 0101', company_domain: 'shop.eg' },
      { ...first, country: 'Narnia', phone: '+49 30 901820' },
      { ...none },
    ]);
    await markOrigins(takeFirst(other.rowIds), { 5: 'store_website' });
    const stranger = await createWorkspace(database);
    await createList(stranger, [{ ...alone, country: 'Egypt' }]);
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

    const isSame = ({
      country,
      isCountryFound,
    }: {
      country: string | null;
      isCountryFound: boolean;
    }) => country === 'US' && !isCountryFound;
    const read = async (sheetId: string) =>
      new Map(
        (await readAll(workspaceId, sheetId)).map(({ lead, other: others }) => [
          lead.work_email,
          others.filter((one) => !isSame(one)),
        ]),
      );
    const place = { country: null, isCountryFound: false, phoneCountries: [], website: null };
    const found = await read(savedId);
    expect(found.size).toBe(4);
    const ofFirst = found.get(first?.work_email ?? '');
    expect(ofFirst).toHaveLength(2);
    expect(ofFirst).toEqual(
      expect.arrayContaining([
        { ...place, country: 'SA', phoneCountries: ['SA'], website: 'shop.eg' },
        { ...place, phoneCountries: ['DE'] },
      ]),
    );
    expect(found.get(none?.work_email ?? '')).toEqual([place]);
    expect(found.get(guess?.work_email ?? '')).toEqual([
      { ...place, country: 'US', isCountryFound: true },
    ]);
    expect(found.get(alone?.work_email ?? '')).toEqual([]);
    expect([...(await read(other.sheetId)).values()].flat()).toEqual([]);
  },
);

test.each([true, false])(
  'the places of hidden leads still count after the list was deleted (live: %s)',
  async (isLive) => {
    const workspaceId = await createWorkspace(database);
    const states = { country: 'United States' };
    const [moved, hidden] = ['moved', 'hidden'].map((name) => ({
      work_email: `${name}@kestrel.example`,
    }));
    const own = await createList(workspaceId, [
      { ...moved, ...states },
      { ...hidden, ...states },
    ]);
    await indexAll(database);
    const saved = await createListOfLeads(database, {
      ...{ workspaceId, requestId: randomUUID(), name: 'Americans', isLive },
      rules: {
        ...({ kind: 'group', id: 'all', match: 'all' } as const),
        rules: [american],
      },
    });
    const sheetId = 'listId' in saved ? saved.listId : '';
    await indexAll(database);
    const before = await readAll(workspaceId, sheetId);
    expect(before.map(({ isPersonLost }) => isPersonLost)).toEqual([false, false]);

    await deleteList(database, { workspaceId, sheetId });
    await indexAll(database);
    await createList(workspaceId, [{ ...hidden, country: 'Egypt' }]);
    await database
      .update(sheetRows)
      .set({ values: sql`${sheetRows.values} || '{"5":"Saudi Arabia"}'::jsonb` })
      .where(eq(sheetRows.id, takeFirst(own.rowIds)));
    await indexAll(database);

    const after = await readAll(workspaceId, sheetId);
    expect(after.map(({ isPersonLost }) => isPersonLost)).toEqual([false, false]);
    const places = after.map(({ lead, other }) => [
      ...new Set([findCountryCode(lead.country ?? ''), ...other.map(({ country }) => country)]),
    ]);
    expect(places.map((countries) => countries.toSorted())).toEqual([
      isLive ? ['SA'] : ['SA', 'US'],
      ['EG', 'US'],
    ]);
    const ownLeads = await readAll(workspaceId, own.sheetId);
    expect(ownLeads.map(({ isPersonLost }) => isPersonLost)).toEqual([false, false]);
  },
);

test('a deleted live search tells what its source leads say now, and who is gone', async () => {
  const workspaceId = await createWorkspace(database);
  const agreement = { agreed_to_ads_on: '2026-04-03', ads_agreement: 'Tick box in our plugin' };
  const person = { country: 'United States', ...agreement };
  const own = await createList(
    workspaceId,
    ['first', 'second', 'third'].map((name) => ({
      ...person,
      name,
      work_email: `${name}@k.example`,
    })),
  );
  await indexAll(database);
  const saved = await createListOfLeads(database, {
    ...{ workspaceId, requestId: randomUUID(), name: 'Americans', isLive: true },
    rules: { ...({ kind: 'group', id: 'all', match: 'all' } as const), rules: [american] },
  });
  const sheetId = 'listId' in saved ? saved.listId : '';
  await deleteList(database, { workspaceId, sheetId });
  const [first = '', second = '', third = ''] = own.rowIds;
  await database
    .update(sheetRows)
    .set({ values: sql`${sheetRows.values} - '7' || '{"3":"new@k.example"}'::jsonb` })
    .where(eq(sheetRows.id, first));
  await markOrigins(second, { 3: 'finder' });
  await own.remove(2);
  const readGone = async () =>
    (await readAll(workspaceId, sheetId)).filter(({ isPersonLost }) => isPersonLost).length;
  expect(await readGone()).toBe(1);
  await indexAll(database);

  const read = await readAll(workspaceId, sheetId);
  expect(read).toMatchObject([
    { rowId: first, lead: { work_email: 'new@k.example' }, agreement: null, isPersonLost: false },
    { rowId: second, origins: { work_email: 'finder' }, isPersonLost: false },
    { lead: { work_email: 'third@k.example' }, isPersonLost: true },
  ]);
  expect(read.some(({ rowId }) => rowId === third)).toBe(false);

  await deleteList(database, { workspaceId, sheetId: own.sheetId });
  expect(await readGone()).toBe(3);
});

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
