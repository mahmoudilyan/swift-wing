import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  closeOldNotices,
  ensureWorkspace,
  finishNotice,
  listLowCredits,
  listNoticeReaders,
  listOpenNotices,
  markEmailSent,
  recordNotice,
  saveSettings,
} from '../src/index.ts';
import type { NewNotice, NoticeKind } from '../src/index.ts';
import { notices, workspaceUsage } from '../src/schema/index.ts';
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

async function readOpen(workspaceId: string, createdSince = new Date(Date.now() - 60_000)) {
  const open = await listOpenNotices(database, { createdSince, limit: 1000 });
  return open.filter((notice) => notice.workspaceId === workspaceId);
}

test('is sent to the people who chose its kind, and to each of them once', async () => {
  const created = await createNotice();
  const { workspaceId } = created;
  await recordNotice(database, created);
  const clerkUserIds = ['user_default', 'user_off', 'user_all'];
  const emails = {
    runFinished: true,
    runPaused: true,
    failure: true,
    lowCredits: true,
    firstVisit: true,
  };
  await saveSettings(database, {
    workspaceId,
    clerkUserId: 'user_off',
    emails: { ...emails, runPaused: false },
  });
  await saveSettings(database, { workspaceId, clerkUserId: 'user_all', emails });
  const [notice] = await readOpen(workspaceId);
  const noticeId = notice?.id ?? '';
  const read = (kind: NoticeKind) =>
    listNoticeReaders(database, { noticeId, workspaceId, kind, clerkUserIds });

  expect(notice).toMatchObject({ kind: 'run_paused', subject: created.subject, path: '/lists' });
  expect(await read('run_paused')).toEqual(['user_default', 'user_all']);
  expect(await read('run_finished')).toEqual(['user_off', 'user_all']);
  expect(await read('low_credits')).toEqual(clerkUserIds);
  expect(await read('first_visit')).toEqual(clerkUserIds);

  await markEmailSent(database, { noticeId, clerkUserId: 'user_default', at: new Date() });
  await markEmailSent(database, { noticeId, clerkUserId: 'user_default', at: new Date() });
  expect(await read('run_paused')).toEqual(['user_all']);
  await finishNotice(database, { noticeId, at: new Date() });
  expect(await readOpen(workspaceId)).toEqual([]);
});

test('is closed without an email when it is too old', async () => {
  const notice = await createNotice();
  await recordNotice(database, notice);
  await database
    .update(notices)
    .set({ createdAt: new Date('2026-12-01T00:00:00Z') })
    .where(eq(notices.workspaceId, notice.workspaceId));

  expect(await readOpen(notice.workspaceId)).toEqual([]);
  await closeOldNotices(database, { createdBefore: new Date('2026-12-02'), at: new Date() });

  expect(await readOpen(notice.workspaceId, new Date(0))).toEqual([]);
});

test('finds workspaces that spent credits and have few left', async () => {
  const at = new Date('2026-12-15T12:00:00Z');
  const create = async (monthlyAllowanceMicros: number | null, spentMicros: number) => {
    const workspaceId = await ensureWorkspace(database, {
      clerkOrganizationId: `org_${randomUUID()}`,
      monthlyAllowanceMicros,
    });
    await database
      .insert(workspaceUsage)
      .values({ workspaceId, month: '2026-12-01', spentMicros })
      .onConflictDoUpdate({
        target: [workspaceUsage.workspaceId, workspaceUsage.month],
        set: { spentMicros },
      });
    return workspaceId;
  };
  const low = await create(2_000_000, 1_060_000);
  await create(2_000_000, 1_000_000);
  await create(1_000_000, 100_000);
  await create(null, 850_000);
  await create(2_000_000, 0);

  expect(await listLowCredits(database, { at, belowMicros: 1_000_000 })).toEqual([
    {
      workspaceId: low,
      month: '2026-12-01',
      allowanceMicros: 2_000_000,
      leftMicros: 940_000,
    },
  ]);
});
