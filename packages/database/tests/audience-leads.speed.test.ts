import { addFoundPeople, addOwnPeople, addSavedSearch } from '@swift-wing/database-testing';
import { expect, test } from 'vitest';
import { readAudienceLeads } from '../src/index.ts';
import { createLeadList, createWorkspace } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';

const database = await openTestDatabase();
const total = 50_000;
const workspaceId = await createWorkspace(database);

function query(text: string, values: unknown[]) {
  return database.$client.query(text, values);
}

async function readEveryLead(sheetId: string) {
  const startedAt = performance.now();
  const found = [];
  let after: string | null = null;
  do {
    const page: Awaited<ReturnType<typeof readAudienceLeads>> = await readAudienceLeads(database, {
      workspaceId,
      sheetId,
      after,
      limit: 10_000,
    });
    found.push(...page.leads);
    after = page.next;
  } while (after !== null);
  return { found, duration: performance.now() - startedAt };
}

test('reads 50,000 leads within two seconds next to 100,000 found emails and phones', async () => {
  const { sheetId } = await createLeadList(database, {
    workspaceId,
    fields: ['name', 'company', 'work_email', 'phone', 'country'],
    leads: [],
  });
  await addOwnPeople(query, { sheetId });
  const foundSheetId = await addFoundPeople(query, workspaceId);
  const savedSearchId = await addSavedSearch(query, { workspaceId, foundSheetId });

  const own = await readEveryLead(sheetId);
  const saved = await readEveryLead(savedSearchId);

  expect(own.found).toHaveLength(total);
  expect(saved.found).toHaveLength(total);
  expect(own.found.every(({ other }) => other.countries.length === 0)).toBe(true);
  expect(saved.found.filter(({ other }) => other.countries.join(' ') === 'US')).toHaveLength(
    total / 2,
  );
  expect(own.duration).toBeLessThan(2000);
  expect(saved.duration).toBeLessThan(2000);
});
