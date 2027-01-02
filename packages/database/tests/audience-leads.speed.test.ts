import {
  addFoundPeople,
  addOwnPeople,
  addSavedSearch,
  allowForSharedMachine,
} from '@swift-wing/database-testing';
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
  const found = await readAudienceLeads(database, { workspaceId, sheetId, limit: 10_000 });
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
  expect(own.found.every(({ other }) => other.length === 0)).toBe(true);
  expect(
    saved.found.every(
      ({ other }) => other.length === 1 && other[0]?.phoneCountries.join(' ') === 'US',
    ),
  ).toBe(true);
  expect(own.duration).toBeLessThan(allowForSharedMachine(2000));
  expect(saved.duration).toBeLessThan(allowForSharedMachine(2000));
});
