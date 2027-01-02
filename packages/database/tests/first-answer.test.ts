import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  changeAudience,
  createAudience,
  findAudience,
  listAudiences,
  readCompanyAnswer,
  readCompanyCountries,
  saveCompanyCountries,
} from '../src/index.ts';
import type { NewAudience } from '../src/index.ts';
import { audiences, audienceTargets, companyCountries, connections } from '../src/schema/index.ts';
import { createLinkedAudience, newConnection } from './audience-fixture.ts';
import { createLeadList, createWorkspace } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';

const database = await openTestDatabase();
const at = new Date('2026-08-01T10:00:00Z');
const platformsSetUp = ['linkedin'] as const;
const person = { userId: 'user_1', userName: 'Ines Falk' };

async function createList() {
  const workspaceId = await createWorkspace(database);
  const { sheetId } = await createLeadList(database, {
    workspaceId,
    name: 'Freight buyers',
    leads: [{ name: 'Ada Byron', work_email: 'ada@kestrel.example' }],
  });
  await database.insert(connections).values(newConnection(workspaceId));
  return { workspaceId, sheetId };
}

type List = Awaited<ReturnType<typeof createList>>;

function make(list: List, change: Partial<NewAudience> = {}) {
  return createAudience(database, {
    ...list,
    requestId: randomUUID(),
    name: `Buyers ${randomUUID()}`,
    platforms: ['linkedin'],
    match: { name: false, email: true, phone: false },
    ticks: { answers: [], usNotice: true, google: false },
    dailyMinute: 1060,
    nextCheckAt: at,
    at,
    person,
    ...change,
  });
}

function change(
  reference: { workspaceId: string; audienceId: string },
  input: Partial<Parameters<typeof changeAudience>[1]> = {},
) {
  return changeAudience(database, {
    ...reference,
    name: 'Changed',
    platforms: ['linkedin'],
    match: { name: false, email: true, phone: false },
    ticks: { answers: [], usNotice: true, google: false },
    at,
    person,
    ...input,
  });
}

async function readStored(workspaceId: string) {
  return {
    countries: await readCompanyCountries(database, workspaceId),
    answers: await database.$count(companyCountries, eq(companyCountries.workspaceId, workspaceId)),
    audiences: await database.$count(audiences, eq(audiences.workspaceId, workspaceId)),
  };
}

test('the first audience is not saved without a country', async () => {
  const list = await createList();

  for (const companyCountries of [undefined, []]) {
    expect(await make(list, { companyCountries })).toEqual({
      status: 'refused',
      problem: 'countries_missing',
    });
  }

  expect(await readStored(list.workspaceId)).toEqual({
    ...{ countries: null, answers: 0, audiences: 0 },
  });
});

test('the first audience and the answer are saved together, and the next one needs no answer', async () => {
  const list = await createList();

  const first = { requestId: randomUUID(), companyCountries: ['SA', 'DE'] };
  expect(await make(list, first)).toMatchObject({ status: 'created' });
  expect(await make(list, first)).toMatchObject({ status: 'repeated' });
  expect(await readCompanyAnswer(database, list.workspaceId)).toEqual({
    countries: ['DE', 'SA'],
    givenByName: 'Ines Falk',
    givenAt: at,
  });

  expect(await make(list)).toMatchObject({ status: 'created' });
  expect(await make(list, { companyCountries: ['DE', 'SA'] })).toMatchObject({ status: 'created' });
  expect(await readStored(list.workspaceId)).toMatchObject({ answers: 1, audiences: 3 });
});

test('the same request with other countries is told what was stored', async () => {
  const list = await createList();
  const first = { requestId: randomUUID(), companyCountries: ['US'] };
  expect(await make(list, first)).toMatchObject({ status: 'created' });

  expect(await make(list, { ...first, companyCountries: ['SA', 'US'] })).toEqual({
    status: 'refused',
    problem: { storedCountries: ['US'] },
  });

  for (const companyCountries of [undefined, [], ['US']]) {
    expect(await make(list, { ...first, companyCountries })).toMatchObject({ status: 'repeated' });
  }
  expect(await readStored(list.workspaceId)).toEqual({
    ...{ countries: ['US'], answers: 1, audiences: 1 },
  });
});

test('an audience that cannot be saved leaves no answer', async () => {
  const { audienceId, workspaceId, sheetId } = await createLinkedAudience(database);
  const list = { workspaceId, sheetId };
  await database.insert(audiences).values({
    ...{ workspaceId, requestId: randomUUID(), name: 'Taken', dailyMinute: 1, nextCheckAt: at },
    ...{ matchesName: false, matchesEmail: true, matchesPhone: false },
    ...{ createdBy: 'user_1', createdByName: 'Ada' },
  });
  const answer = { companyCountries: ['DE'] };

  const refused = [
    await make(list, { ...answer, name: 'taken' }),
    await make(list, { ...answer, platforms: ['meta'] }),
    await make({ ...list, sheetId: randomUUID() }, answer),
    await change({ workspaceId, audienceId }, { ...answer, name: 'Taken' }),
    await change({ workspaceId, audienceId }, { ...answer, platforms: ['meta'] }),
    await change({ workspaceId, audienceId: randomUUID() }, answer),
  ];

  expect(refused).toEqual([
    { status: 'refused', problem: 'name_taken' },
    { status: 'refused', problem: { notConnected: 'meta' } },
    { status: 'list_not_found' },
    { status: 'refused', problem: 'name_taken' },
    { status: 'refused', problem: { notConnected: 'meta' } },
    { status: 'not_found' },
  ]);
  expect(await readStored(workspaceId)).toEqual({ countries: null, answers: 0, audiences: 2 });
  const [target] = await database
    .select({ requested: audienceTargets.requestedRevision })
    .from(audienceTargets)
    .where(eq(audienceTargets.audienceId, audienceId));
  expect(target).toEqual({ requested: 1 });
});

test('of two first answers at the same time only one counts, and the other audience is not saved', async () => {
  const list = await createList();

  const made = await Promise.all(
    ['DE', 'US'].map((code) => make(list, { companyCountries: [code] })),
  );

  const { countries, ...counts } = await readStored(list.workspaceId);
  expect(counts).toEqual({ answers: 1, audiences: 1 });
  expect(made.filter(({ status }) => status === 'created')).toHaveLength(1);
  expect(made.find(({ status }) => status !== 'created')).toEqual({
    status: 'refused',
    problem: { storedCountries: countries },
  });
});

test('an audience from before the question is changed only together with an answer', async () => {
  const { audienceId, workspaceId } = await createLinkedAudience(database);
  const reference = { workspaceId, audienceId };
  const read = () => findAudience(database, { ...reference, platformsSetUp, at });
  expect(await read()).toMatchObject({ hasCompanyCountries: false });

  expect(await change(reference)).toEqual({ status: 'refused', problem: 'countries_missing' });
  expect(await change({ ...reference, audienceId: randomUUID() })).toEqual({ status: 'not_found' });
  expect(await change(reference, { companyCountries: ['DE'] })).toMatchObject({
    status: 'changed',
  });

  expect(await read()).toMatchObject({ name: 'Changed', hasCompanyCountries: true });
  expect(await readStored(workspaceId)).toMatchObject({ countries: ['DE'], answers: 1 });
  expect(await change(reference, { companyCountries: ['US'] })).toEqual({
    status: 'refused',
    problem: { storedCountries: ['DE'] },
  });
  expect(await change(reference, { name: 'Again' })).toMatchObject({ status: 'changed' });
  expect(await readStored(workspaceId)).toMatchObject({ countries: ['DE'], answers: 1 });
});

test('the answer of one workspace does not count for another one', async () => {
  const list = await createList();
  const other = await createList();
  await make(other, { companyCountries: ['US'] });

  expect(await make(list)).toEqual({ status: 'refused', problem: 'countries_missing' });
  expect(await make(list, { companyCountries: ['DE'] })).toMatchObject({ status: 'created' });

  expect(await readCompanyCountries(database, other.workspaceId)).toEqual(['US']);
  expect(
    await listAudiences(database, { workspaceId: other.workspaceId, platformsSetUp, at }),
  ).toHaveLength(1);
});

test('a first answer, a change in the settings and a daily check do not block each other', async () => {
  const { audienceId, workspaceId, sheetId } = await createLinkedAudience(database);
  const code = (index: number) => (index % 2 === 0 ? 'DE' : 'US');

  await Promise.all(
    Array.from({ length: 12 }, (_, index) => [
      change({ workspaceId, audienceId }, { companyCountries: ['DE'], name: `Name ${index}` }),
      make({ workspaceId, sheetId }, { companyCountries: ['DE'] }),
      database.transaction((transaction) =>
        saveCompanyCountries(transaction, { workspaceId, countries: [code(index)], person, at }),
      ),
    ]).flat(),
  );

  expect(await readCompanyCountries(database, workspaceId)).not.toBeNull();
});
