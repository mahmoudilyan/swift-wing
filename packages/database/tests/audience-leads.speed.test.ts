import { expect, test } from 'vitest';
import { readAudienceLeads } from '../src/index.ts';
import { sheetRows } from '../src/schema/index.ts';
import { createLeadList, createWorkspace } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';

const database = await openTestDatabase();

test('reads 50,000 leads within two seconds', async () => {
  const workspaceId = await createWorkspace(database);
  const { sheetId } = await createLeadList(database, {
    workspaceId,
    fields: ['name', 'work_email', 'phone'],
    leads: [],
  });
  const total = 50_000;
  const batch = 5000;
  for (let start = 0; start < total; start += batch) {
    await database.insert(sheetRows).values(
      Array.from({ length: batch }, (_, index) => ({
        sheetId,
        position: start + index + 1,
        values: {
          1: `Person ${start + index}`,
          2: `person${start + index}@kestrel.example`,
          3: '+49 30 1234567',
        },
      })),
    );
  }
  const started = performance.now();
  const found = [];
  let after: string | null = null;
  do {
    const page: Awaited<ReturnType<typeof readAudienceLeads>> = await readAudienceLeads(database, {
      workspaceId,
      sheetId,
      after,
      limit: 10_000,
      findsOwnDetails: false,
    });
    found.push(...page.leads);
    after = page.next;
  } while (after !== null);
  expect(found).toHaveLength(total);
  expect(performance.now() - started).toBeLessThan(2000);
});
