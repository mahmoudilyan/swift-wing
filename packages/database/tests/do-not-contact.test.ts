import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  addLeadsToDoNotContact,
  addToDoNotContact,
  countDoNotContact,
  createLeadList as createListOfLeads,
  isDoNotContact,
} from '../src/index.ts';
import { indexWorkspaceChanges } from '../src/queries/index-changes.ts';
import { sheetRows } from '../src/schema/index.ts';
import { createLeadList, createWorkspace } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';
import { peopleRules } from './people-build.ts';

const database = await openTestDatabase();
const email = { kind: 'email' as const, key: 'ada@acme.com' };
const linkedin = { kind: 'linkedin' as const, key: 'ada' };
const nameAndCompany = { kind: 'name_company' as const, key: 'ada|acme' };

test('counts a person once, also when two entries turn out to be the same person', async () => {
  const workspaceId = await createWorkspace(database);
  await addToDoNotContact(database, { workspaceId, leadKeys: [email] });
  await addToDoNotContact(database, { workspaceId, leadKeys: [linkedin] });
  expect(await countDoNotContact(database, workspaceId)).toBe(2);

  await Promise.all(
    [1, 2, 3].map(() =>
      addToDoNotContact(database, { workspaceId, leadKeys: [email, linkedin, nameAndCompany] }),
    ),
  );

  expect(await countDoNotContact(database, workspaceId)).toBe(1);
  expect(await isDoNotContact(database, { workspaceId, leadKeys: [nameAndCompany] })).toBe(true);
  const otherEmail = { kind: 'email' as const, key: 'another@acme.com' };
  expect(
    await isDoNotContact(database, { workspaceId, leadKeys: [otherEmail, nameAndCompany] }),
  ).toBe(false);
  expect(
    await isDoNotContact(database, {
      workspaceId: await createWorkspace(database),
      leadKeys: [email],
    }),
  ).toBe(false);
  expect(await addToDoNotContact(database, { workspaceId, leadKeys: [] })).toBe(false);
});

test('takes chosen leads of a list, with what is known about them from other lists', async () => {
  const workspaceId = await createWorkspace(database);
  await createLeadList(database, {
    workspaceId,
    leads: [{ linkedin_url: 'linkedin.com/in/ada', work_email: 'ada@acme.com', job_title: 'CEO' }],
  });
  const { sheetId, rowIds } = await createLeadList(database, {
    workspaceId,
    leads: [{ work_email: 'ada@acme.com' }, { name: 'Bob', company: 'Birch' }, {}],
  });
  await indexWorkspaceChanges(database, { workspaceId });
  const live = { workspaceId, requestId: randomUUID(), name: 'CEOs', isLive: true };
  await createListOfLeads(database, { ...live, rules: peopleRules });
  const add = (request: Partial<Parameters<typeof addLeadsToDoNotContact>[1]>) =>
    addLeadsToDoNotContact(database, { workspaceId, sheetId, rowIds, ...request });

  expect(await add({ workspaceId: await createWorkspace(database) })).toBeUndefined();
  expect(await add({ sheetId: live.requestId })).toBe(0);
  expect(await add({})).toBe(2);
  expect(await isDoNotContact(database, { workspaceId, leadKeys: [linkedin] })).toBe(true);
  const members = await database
    .select({ id: sheetRows.id })
    .from(sheetRows)
    .where(eq(sheetRows.sheetId, live.requestId));
  expect(await add({ sheetId: live.requestId, rowIds: members.map(({ id }) => id) })).toBe(1);
  expect(await countDoNotContact(database, workspaceId)).toBe(2);
});

test('finds a person among thousands of keys, in their own workspace only', async () => {
  const workspaceId = await createWorkspace(database);
  await addToDoNotContact(database, { workspaceId, leadKeys: [email] });
  const others = Array.from({ length: 5000 }, (_, index) => ({
    kind: 'email' as const,
    key: `person${index}@acme.com`,
  }));
  const isListed = (request: { workspaceId: string }) =>
    isDoNotContact(database, { ...request, leadKeys: [...others, email] });

  expect(await isListed({ workspaceId })).toBe(true);
  expect(await isListed({ workspaceId: await createWorkspace(database) })).toBe(false);
});
