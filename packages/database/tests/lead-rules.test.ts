import type { Rule, RuleGroup } from '@swift-wing/shared';
import { eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import { indexWorkspaceChanges } from '../src/queries/index-changes.ts';
import { countLeadPeople, previewLeads } from '../src/queries/lead-preview.ts';
import { leads } from '../src/schema/index.ts';
import { createLeadList, createWorkspace } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';

const database = await openTestDatabase();
const workspaceId = await createWorkspace(database);

const first = await createLeadList(database, {
  workspaceId,
  name: 'First',
  fields: [
    'name',
    'company',
    'job_title',
    'company_domain',
    'country',
    'company_size',
    'work_email',
  ],
  leads: [
    {
      name: 'Ada',
      company: '100% Acme',
      job_title: 'Head of Sales',
      company_domain: 'acme.com',
      country: 'Germany',
      company_size: '201-500',
      work_email: 'ada@acme.com',
    },
    {
      name: 'Bob',
      company: 'Birch_Co',
      job_title: 'CEO',
      company_domain: 'birch.com',
      country: 'France',
      company_size: '20',
      work_email: 'bob@birch.com',
    },
    { name: 'Cleo', company: 'Cedar' },
  ],
});
const second = await createLeadList(database, {
  workspaceId,
  name: 'Second',
  leads: [
    { name: 'Ada', work_email: 'ada@acme.com', job_title: 'CEO' },
    { name: 'Dan', company: 'Dune', job_title: String.raw`Back\slash` },
  ],
});
await indexWorkspaceChanges(database, { workspaceId });
await database.update(leads).set({ isEmailVerified: true }).where(eq(leads.name, 'Ada'));

const stranger = await createLeadList(database, {
  workspaceId: await createWorkspace(database),
  leads: [{ name: 'Eve', job_title: 'CEO' }],
});
await indexWorkspaceChanges(database, stranger);

function group(...rules: RuleGroup['rules']): RuleGroup {
  return { kind: 'group', id: 'top', match: 'all', rules };
}

function rule(choice: Partial<Rule>, id = 'a'): Rule {
  return { kind: 'rule', id, field: 'job_title', operator: 'any_of', values: [], ...choice };
}

async function findNames(rules: RuleGroup) {
  const { people, matchCount } = await previewLeads(database, { workspaceId, rules });
  expect(matchCount).toBe(people.length);
  return people
    .map(({ name }) => name)
    .toSorted()
    .join(' ');
}

test.each<[string, Partial<Rule>]>([
  ['Ada Bob', { operator: 'any_of', values: ['ceo'] }],
  ['Ada', { operator: 'contains', values: ['head OF'] }],
  ['Ada Bob Cleo Dan', { operator: 'not_contains', values: ['head of'] }],
  ['Cleo', { operator: 'is_empty' }],
  ['Ada Bob Dan', { operator: 'is_not_empty' }],
  ['Dan', { operator: 'contains', values: ['k\\s'] }],
  ['Ada', { field: 'company', operator: 'contains', values: ['%'] }],
  ['Bob', { field: 'company', operator: 'contains', values: ['_'] }],
  ['Ada', { field: 'company_domain', operator: 'any_of', values: ['https://www.ACME.com/x'] }],
  ['Ada', { field: 'country', operator: 'any_of', values: ['DE'] }],
  ['Ada Bob Cleo Dan', { field: 'country', operator: 'none_of', values: ['Germany'] }],
  ['Ada', { field: 'company_size', operator: 'between', from: 201, to: 300 }],
  ['Ada', { field: 'company_size', operator: 'over', from: 20 }],
  ['Bob', { field: 'company_size', operator: 'under', to: 201 }],
  ['Ada Cleo Dan', { field: 'company_size', operator: 'is_empty' }],
  ['Ada', { field: 'work_email', operator: 'is', values: ['verified'] }],
  ['Bob', { field: 'work_email', operator: 'is', values: ['not_verified'] }],
  ['Ada Bob', { field: 'work_email', operator: 'is', values: ['not_verified', 'verified'] }],
  ['Bob Cleo Dan', { field: 'work_email', operator: 'is_not', values: ['verified'] }],
  ['Cleo Dan', { field: 'work_email', operator: 'is_empty' }],
  ['Ada Dan', { field: 'list', operator: 'is', values: [second.sheetId] }],
  ['Bob Cleo', { field: 'list', operator: 'is_not', values: [second.sheetId] }],
  ['', { field: 'list', operator: 'is', values: [stranger.sheetId] }],
])('finds %j by a rule', async (names, choice) => {
  expect(await findNames(group(rule(choice)))).toBe(names);
});

test('joins rules and groups by all or by any', async () => {
  const ceo = rule({ values: ['CEO'] });
  const german = rule({ field: 'country', values: ['Germany'] }, 'b');
  const inBoth = rule(
    { field: 'list', operator: 'is', values: [first.sheetId, second.sheetId] },
    'c',
  );

  expect(await findNames({ ...group(ceo, german), match: 'any' })).toBe('Ada Bob');
  expect(await findNames(group(ceo, german))).toBe('');
  expect(
    await findNames(group(inBoth, { kind: 'group', id: 'g', match: 'any', rules: [ceo, german] })),
  ).toBe('Ada Bob');
});

test('shows the people with the oldest matching lead first', async () => {
  const rules = group(rule({ values: ['CEO', 'Head of Sales', String.raw`Back\slash`] }));

  const { people } = await previewLeads(database, { workspaceId, rules });

  expect(people.map(({ name }) => name)).toEqual(['Ada', 'Bob', 'Dan']);
});

test('counts people, not leads', async () => {
  expect(await countLeadPeople(database, workspaceId)).toEqual({ peopleCount: 4, listCount: 2 });
  expect(
    await previewLeads(database, {
      workspaceId,
      rules: group(rule({ field: 'name', values: ['Ada'] })),
    }),
  ).toMatchObject({ totalCount: 4, matchCount: 1, isExact: true, advice: null });
});

test('names the rule that leaves nobody', async () => {
  const rules = group(
    rule({ field: 'work_email', operator: 'is_not_empty' }),
    rule({ field: 'country', values: ['Japan'] }, 'b'),
  );

  expect(await previewLeads(database, { workspaceId, rules })).toEqual({
    totalCount: 4,
    matchCount: 0,
    isExact: true,
    people: [],
    advice: { kind: 'rule', id: 'b', countWithout: 2 },
  });
});

test('a lead without a person goes by its company, then its domain', async () => {
  const ownId = await createWorkspace(database);
  await createLeadList(database, {
    workspaceId: ownId,
    fields: ['name', 'company', 'company_domain'],
    leads: [
      { company: 'متجر النور', company_domain: 'noor.example' },
      { company_domain: 'reem.example' },
    ],
  });
  await indexWorkspaceChanges(database, { workspaceId: ownId });

  const rules = group(rule({ field: 'company_domain', operator: 'is_not_empty' }));
  const { people } = await previewLeads(database, { workspaceId: ownId, rules });
  expect(people).toEqual([
    { name: 'متجر النور', jobTitle: '', company: 'متجر النور' },
    { name: 'reem.example', jobTitle: '', company: 'reem.example' },
  ]);
});

test('finds the leads with and without an agreement to ads', async () => {
  const list = await createLeadList(database, {
    workspaceId: await createWorkspace(database),
    fields: ['name', 'agreed_to_ads_on', 'ads_agreement'],
    leads: [
      { name: 'Fay', agreed_to_ads_on: '2026-04-03', ads_agreement: 'Tick box in our plugin' },
      { name: 'Gus', agreed_to_ads_on: 'yes' },
    ],
  });
  await indexWorkspaceChanges(database, list);
  const find = async (choice: Partial<Rule>) => {
    const rules = group(rule(choice));
    const { people } = await previewLeads(database, { workspaceId: list.workspaceId, rules });
    return people.map(({ name }) => name);
  };

  expect(await find({ field: 'agreed_to_ads_on', operator: 'is_not_empty' })).toEqual(['Fay']);
  expect(await find({ field: 'agreed_to_ads_on', operator: 'is_empty' })).toEqual(['Gus']);
  expect(await find({ field: 'ads_agreement', operator: 'contains', values: ['PLUGIN'] })).toEqual([
    'Fay',
  ]);
});
