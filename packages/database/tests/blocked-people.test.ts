import { leadKeys } from '@swift-wing/shared';
import { asc, eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  addLeadsToDoNotContact,
  addToDoNotContact,
  isDoNotContact,
  readAudienceLeads,
} from '../src/index.ts';
import { doNotContactPhones } from '../src/schema/index.ts';
import { createLeadList, createWorkspace } from './lead-list.ts';
import type { TestLead } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';
import { indexAll } from './read-by-field.ts';

const database = await openTestDatabase();
const fields = ['name', 'company', 'work_email', 'phone', 'linkedin_url'] as const;
const names = { name: 'Ada Lane', company: 'Acme' };
const ada = { ...names, work_email: 'ada@acme.com' };
const first = { ...names, linkedin_url: 'linkedin.com/in/x', phone: '+966500000102' };
const second = { ...names, linkedin_url: 'linkedin.com/in/y', phone: '+966500000103' };
const firstPhones = [first.phone, second.phone];

async function openWorkspace() {
  const workspaceId = await createWorkspace(database);
  async function addList(...leads: readonly TestLead[]) {
    const list = await createLeadList(database, { workspaceId, fields, leads });
    await indexAll(database);
    return {
      block: () => addLeadsToDoNotContact(database, list),
      readOptedOut: async () => {
        const { leads: read } = await readAudienceLeads(database, {
          ...{ workspaceId, sheetId: list.sheetId, after: null, limit: 10, findsOwnDetails: false },
        });
        return read.map(({ isOptedOut }) => isOptedOut);
      },
    };
  }
  return {
    addList,
    block: (lead: TestLead) =>
      addToDoNotContact(database, { workspaceId, leadKeys: leadKeys(lead) }),
    areBlocked: (...leads: readonly TestLead[]) =>
      Promise.all(
        leads.map((lead) => isDoNotContact(database, { workspaceId, leadKeys: leadKeys(lead) })),
      ),
    listPhones: async () => {
      const found = await database
        .select({ phone: doNotContactPhones.phone })
        .from(doNotContactPhones)
        .where(eq(doNotContactPhones.workspaceId, workspaceId))
        .orderBy(asc(doNotContactPhones.phone));
      return found.map(({ phone }) => phone);
    },
  };
}

test.each([
  ['in one order', [first, second]],
  ['in the other order', [second, first]],
])('the index frees nobody who was blocked by name, %s', async (_, leads) => {
  const { addList, areBlocked, listPhones } = await openWorkspace();
  const blocked = await addList(ada);
  await blocked.block();
  expect(await areBlocked(...leads)).toEqual([true, true]);

  const list = await addList(...leads);
  await indexAll(database);

  expect(await areBlocked(...leads)).toEqual([true, true]);
  expect(await list.readOptedOut()).toEqual([true, true]);
  expect(await listPhones()).toEqual(firstPhones);
  expect(await areBlocked({ ...names, work_email: 'other@acme.com' })).toEqual([false]);
});

test('the index frees nobody when it finds that two entries are one person', async () => {
  const { addList, areBlocked, block } = await openWorkspace();
  await block({ linkedin_url: first.linkedin_url });
  await block(ada);
  expect(await areBlocked(second)).toEqual([true]);

  await addList({ work_email: ada.work_email, linkedin_url: first.linkedin_url });

  expect(await areBlocked(first, second)).toEqual([true, true]);
});

test('blocking somebody frees nobody with the same name', async () => {
  const { areBlocked, block } = await openWorkspace();
  await block(ada);

  await block(first);

  expect(await areBlocked(first, second)).toEqual([true, true]);
});

test.each(['first', 'last'])(
  'a person blocked by name only is blocked in all their leads, blocked %s',
  async (when) => {
    const { addList, listPhones } = await openWorkspace();
    const linkedin = 'linkedin.com/in/ada';
    const phone = '+966500000101';
    const byName = await addList(names);
    if (when === 'first') {
      await byName.block();
    }
    await addList({ ...ada, linkedin_url: linkedin });
    const last = await addList({ linkedin_url: linkedin, phone }, { work_email: 'bob@acme.com' });
    if (when === 'last') {
      await byName.block();
    }
    await indexAll(database);

    expect(await listPhones()).toEqual([phone]);
    expect(await last.readOptedOut()).toEqual([true, false]);
  },
);

test('somebody with the same name who is known to be another person stays free', async () => {
  const { addList, areBlocked } = await openWorkspace();
  const blocked = await addList(ada);
  await blocked.block();
  const other = { ...names, work_email: 'other@acme.com', linkedin_url: second.linkedin_url };

  const list = await addList(other, { linkedin_url: second.linkedin_url, phone: second.phone });

  expect(await list.readOptedOut()).toEqual([false, false]);
  expect(await areBlocked({ work_email: other.work_email })).toEqual([false]);
});
