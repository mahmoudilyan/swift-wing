import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import { ensureWorkspace, recordNotice } from '../src/index.ts';
import type { NewNotice } from '../src/index.ts';
import { notices } from '../src/schema/index.ts';
import { openTestDatabase } from './open-test-database.ts';

const database = await openTestDatabase();

async function createNotice(): Promise<NewNotice> {
  const workspaceId = await ensureWorkspace(database, {
    clerkOrganizationId: `org_${randomUUID()}`,
    monthlyAllowanceMicros: null,
  });
  return {
    workspaceId,
    kind: 'run_paused',
    key: 'run:1:2',
    subject: 'Work email paused',
    text: '92 of 104 leads are done.',
    path: '/lists',
  };
}

test('20 parallel notices with one key are saved once, in each workspace', async () => {
  const [notice, other] = await Promise.all([createNotice(), createNotice()]);

  const results = await Promise.all(
    Array.from({ length: 20 }, () => recordNotice(database, notice)),
  );

  expect(results.filter(Boolean)).toHaveLength(1);
  expect(await recordNotice(database, other)).toBe(true);
  expect(await recordNotice(database, { ...notice, key: 'run:1:3' })).toBe(true);
  expect(
    await database.select().from(notices).where(eq(notices.workspaceId, other.workspaceId)),
  ).toMatchObject([{ ...other, finishedAt: null }]);
});

test('is undone with the change it belongs to', async () => {
  const notice = await createNotice();
  const undo = new Error('Undo everything');

  await expect(
    database.transaction(async (transaction) => {
      await recordNotice(transaction, notice);
      throw undo;
    }),
  ).rejects.toBe(undo);

  expect(await database.$count(notices, eq(notices.workspaceId, notice.workspaceId))).toBe(0);
});
