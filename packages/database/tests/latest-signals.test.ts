import { randomUUID } from 'node:crypto';
import { emptyLeadView } from '@swift-wing/shared';
import { eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import { findListHead, listLeads } from '../src/index.ts';
import { signalHits } from '../src/schema/index.ts';
import { createLeadList, createWorkspace } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';
import { createSignal, createSite, newHit, newPageSignal } from './signal-fixture.ts';

const database = await openTestDatabase();
const today = new Date('2026-12-28T10:00:00.000Z');
const yesterday = new Date('2026-12-27T10:00:00.000Z');

async function openList() {
  const workspaceId = await createWorkspace(database);
  const siteId = await createSite(database, workspaceId);
  const leads = ['Noor Store', 'Acme', 'Gone', 'Quiet'].map((company) => ({ company }));
  const list = await createLeadList(database, { workspaceId, leads });
  const { sheetId } = list;
  const signalId = await createSignal(database, newPageSignal({ workspaceId, siteId, sheetId }));
  return {
    ...list,
    async addHit(index: number, happenedAt: Date) {
      const id = randomUUID();
      const rowId = list.rowIds[index];
      const hit = { ...newHit({ workspaceId, signalId }), id, dedupeKey: id };
      await database.insert(signalHits).values({ ...hit, sheetId, rowId, happenedAt });
      return id;
    },
    async readSignals() {
      const reference = { workspaceId, sheetId };
      const page = { limit: 50, offset: 0, view: emptyLeadView };
      const found = await listLeads(database, { ...reference, ...page });
      const head = await findListHead(database, reference);
      return {
        count: head?.signalLeadCount,
        signals: found?.leads.map(({ latestSignal }) => latestSignal?.hitId ?? null),
        first: found?.leads[0]?.latestSignal,
      };
    },
  };
}

test('shows the newest signal of every lead and counts the leads that have one', async () => {
  const list = await openList();
  expect(await list.readSignals()).toMatchObject({ count: 0, signals: [null, null, null, null] });

  const newest = await list.addHit(0, today);
  await list.addHit(0, yesterday);
  const other = await list.addHit(1, yesterday);
  await list.addHit(2, today);
  await list.remove(2);

  expect(await list.readSignals()).toEqual({
    count: 2,
    signals: [newest, other, null],
    first: {
      hitId: newest,
      happenedAt: today.toISOString(),
      facts: { kind: 'page_viewed', path: '/pricing', title: '', times: 2, withinDays: 7 },
    },
  });
});

test('leaves out a signal that was the wrong company', async () => {
  const list = await openList();
  const wrong = await list.addHit(0, today);
  const right = await list.addHit(0, yesterday);
  const mark = { wrongAt: today, wrongBy: 'user_1' };
  await database.update(signalHits).set(mark).where(eq(signalHits.id, wrong));

  expect(await list.readSignals()).toMatchObject({ count: 1, first: { hitId: right } });
  await database.update(signalHits).set(mark).where(eq(signalHits.id, right));
  expect(await list.readSignals()).toMatchObject({ count: 0, first: null });
});
