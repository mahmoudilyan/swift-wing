import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  collectCounters,
  events,
  sheetRows,
  sheets,
  signalHits,
  signalViews,
  siteEvents,
  sites,
  siteVisitors,
  trackedSignals,
  workflows,
} from '../src/schema/index.ts';
import { purgeSheet } from '../src/index.ts';
import { expectRefusal } from './expect-refusal.ts';
import { openTestDatabase } from './open-test-database.ts';
import { createSheetFixture } from './sheet-fixture.ts';
import {
  createSignal,
  createSite,
  createSiteKey,
  createVisitor,
  newHit,
  newPageSignal,
  newPageView,
  newSite,
} from './signal-fixture.ts';
import { takeFirst } from './take-first.ts';
import { createWorkflow } from './workflow-fixture.ts';

const database = await openTestDatabase();

async function createPlace() {
  const { workspaceId, sheetId, rowIds } = await createSheetFixture(database);
  const siteId = await createSite(database, workspaceId);
  return { workspaceId, sheetId, siteId, rowId: takeFirst(rowIds) };
}

async function createHitPlace() {
  const place = await createPlace();
  return { ...place, signalId: await createSignal(database, newPageSignal(place)) };
}

function countOnce(results: readonly unknown[][]) {
  return results.flat().length;
}

test('a workspace has a domain once, until the site is deleted', async () => {
  const { workspaceId, siteId } = await createPlace();
  const again = () => database.insert(sites).values(newSite(workspaceId));

  await expectRefusal(again(), 'sites_one_per_domain');
  await database.update(sites).set({ deletedAt: new Date() }).where(eq(sites.id, siteId));
  await expect(again()).resolves.toBeDefined();
  await expect(createPlace()).resolves.toBeDefined();
});

test('a site key is well formed and belongs to one site', async () => {
  const { workspaceId } = await createPlace();
  const publicKey = createSiteKey();
  const add = (values: Partial<typeof sites.$inferInsert>) =>
    database.insert(sites).values({ ...newSite(workspaceId), domain: randomUUID(), ...values });

  await expect(add({ publicKey })).resolves.toBeDefined();
  await expectRefusal(add({ publicKey }), 'sites_publicKey_unique');
  await expectRefusal(add({ publicKey: 'sw_short' }), 'sites_public_key');
});

test('stores an event of a visitor once, however often it arrives', async () => {
  const { siteId, workspaceId } = await createPlace();
  const visitorId = await createVisitor(database, { siteId, workspaceId });
  const event = newPageView({ siteId, workspaceId, visitorId });
  const sent = await Promise.all(
    Array.from({ length: 10 }, () =>
      database
        .insert(siteEvents)
        .values(event)
        .onConflictDoNothing()
        .returning({ id: siteEvents.id }),
    ),
  );

  expect(countOnce(sent)).toBe(1);
  const add = (change: Partial<typeof siteEvents.$inferInsert>) =>
    database.insert(siteEvents).values({ ...event, id: randomUUID(), ...change });
  await expectRefusal(add({ path: null }), 'site_events_values');
  await expectRefusal(add({ kind: 'form' }), 'site_events_values');
  await expectRefusal(add({ kind: 'page', email: 'sara@noor.example' }), 'site_events_values');
  await expect(add({ kind: 'form', email: 'sara@noor.example' })).resolves.toBeDefined();
  const identify = { kind: 'identify', path: null, pageKey: null } as const;
  await expect(add({ ...identify, email: 'sara@noor.example' })).resolves.toBeDefined();
  await expectRefusal(
    add({ ...identify, email: 'sara@noor.example', seconds: 4 }),
    'site_events_pages',
  );
});

test('keeps visitors in the workspace of their site', async () => {
  const mine = await createPlace();
  const theirs = await createPlace();
  const visitor = { workspaceId: mine.workspaceId, siteId: theirs.siteId, visitorId: randomUUID() };

  await expect(database.insert(siteVisitors).values(visitor)).rejects.toMatchObject({
    cause: { code: '23503' },
  });
  await expectRefusal(
    database
      .insert(siteVisitors)
      .values({ ...visitor, siteId: mine.siteId, companyDomain: 'noor.example' }),
    'site_visitors_identified',
  );
});

test('counts what a site sends in one row for each window', async () => {
  const { siteId } = await createPlace();
  const windowStart = new Date('2026-12-28T10:00:00Z');
  const add = () =>
    database
      .insert(collectCounters)
      .values({ siteId, kind: 'site', windowStart, count: 1 })
      .onConflictDoUpdate({
        target: [
          collectCounters.siteId,
          collectCounters.kind,
          collectCounters.subject,
          collectCounters.windowStart,
        ],
        set: { count: sql`${collectCounters.count} + 1` },
      });
  await Promise.all(Array.from({ length: 10 }, add));

  const counters = await database
    .select({ count: collectCounters.count })
    .from(collectCounters)
    .where(eq(collectCounters.siteId, siteId));
  expect(counters).toEqual([{ count: 10 }]);
});

test('a signal uses the site, the list and the workflow of its own workspace', async () => {
  const mine = await createPlace();
  const theirs = await createPlace();
  const signal = newPageSignal(mine);
  const { workflowId } = await createWorkflow(database, theirs.workspaceId);

  for (const foreign of [{ siteId: theirs.siteId }, { sheetId: theirs.sheetId }, { workflowId }]) {
    await expect(createSignal(database, { ...signal, ...foreign })).rejects.toMatchObject({
      cause: { code: '23503' },
    });
  }
  await expect(createSignal(database, signal)).resolves.toBeDefined();
});

test('refuses signals that do not fit together', async () => {
  const place = await createPlace();
  const signal = newPageSignal(place);
  const at = new Date();

  await expectRefusal(
    createSignal(database, { ...signal, siteId: null }),
    'tracked_signals_settings',
  );
  await expectRefusal(
    createSignal(database, { ...signal, kind: 'form_sent' }),
    'tracked_signals_settings',
  );
  await expectRefusal(
    createSignal(database, { ...signal, restDays: 91 }),
    'tracked_signals_limits',
  );
  await expectRefusal(
    createSignal(database, { ...signal, mostPerDay: 0 }),
    'tracked_signals_limits',
  );
  await expectRefusal(createSignal(database, { ...signal, name: '' }), 'tracked_signals_name');
  await expectRefusal(
    createSignal(database, { ...signal, deletedAt: at, enabledSince: at }),
    'tracked_signals_deleted',
  );
});

test('only signals that cost credits have a limit of credits, and only they need no website', async () => {
  const { sheetId, siteId, workspaceId } = await createPlace();
  const own = { workspaceId, sheetId, name: 'Hiring', createdBy: 'user_1' };
  const hiring = {
    ...{ ...own, kind: 'job_posted' as const, monthlyLimitMicros: 100_000 },
    settings: {
      ...{ kind: 'job_posted' as const, sheetId, words: ['Buyer'] },
      lookIn: 'title' as const,
    },
  };
  const meeting = {
    ...{ ...own, kind: 'meeting' as const },
    settings: { kind: 'meeting' as const, change: 'any' as const },
  };

  await expect(createSignal(database, hiring)).resolves.toBeDefined();
  await expect(createSignal(database, meeting)).resolves.toBeDefined();
  for (const monthlyLimitMicros of [null, 0, 999, 100_000_001]) {
    await expectRefusal(
      createSignal(database, { ...hiring, monthlyLimitMicros }),
      'tracked_signals_credits',
    );
  }
  await expectRefusal(
    createSignal(database, { ...meeting, monthlyLimitMicros: 5000 }),
    'tracked_signals_credits',
  );
  for (const signal of [hiring, meeting]) {
    await expectRefusal(createSignal(database, { ...signal, siteId }), 'tracked_signals_settings');
  }
});

test('a workflow belongs to one signal, and the signal stays when the workflow goes', async () => {
  const place = await createPlace();
  const { workflowId } = await createWorkflow(database, place.workspaceId);
  const signal = { ...newPageSignal(place), workflowId };
  const id = await createSignal(database, signal);

  await expectRefusal(
    createSignal(database, signal),
    'tracked_signals_workspaceId_workflowId_unique',
  );
  await database.delete(workflows).where(eq(workflows.id, workflowId));
  const kept = await database.select().from(trackedSignals).where(eq(trackedSignals.id, id));
  expect(kept).toMatchObject([{ workspaceId: place.workspaceId, workflowId: null }]);
});

test('records a hit once, also when ten jobs find it together', async () => {
  const place = await createHitPlace();
  const { workspaceId, signalId } = place;
  const hit = newHit({ workspaceId, signalId });
  const found = await Promise.all(
    Array.from({ length: 10 }, () =>
      database
        .insert(signalHits)
        .values(hit)
        .onConflictDoNothing()
        .returning({ id: signalHits.id }),
    ),
  );
  expect(countOnce(found)).toBe(1);

  const other = await createSignal(database, newPageSignal(place));
  await expect(
    database.insert(signalHits).values({ ...hit, signalId: other }),
  ).resolves.toBeDefined();
});

test('a hit that is held back starts nothing, and a wrong one says who said so', async () => {
  const { workspaceId, signalId } = await createHitPlace();
  const add = (change: Partial<typeof signalHits.$inferInsert>) =>
    database
      .insert(signalHits)
      .values({ ...newHit({ workspaceId, signalId }), dedupeKey: randomUUID(), ...change });
  const eventId = randomUUID();

  await expect(add({ holdReason: 'resting' })).resolves.toBeDefined();
  await expect(add({ eventId })).resolves.toBeDefined();
  await expectRefusal(add({ eventId }), 'signal_hits_eventId_unique');
  await expectRefusal(add({ holdReason: 'resting', eventId: randomUUID() }), 'signal_hits_held');
  await expectRefusal(add({ wrongAt: new Date() }), 'signal_hits_wrong');
  await expectRefusal(add({ companyDomain: '' }), 'signal_hits_company');
  await expect(add({ creditMicros: 1000 })).resolves.toBeDefined();
  await expectRefusal(add({ creditMicros: -1 }), 'signal_hits_credits');
  await expectRefusal(add({ creditMicros: 1000, holdReason: 'resting' }), 'signal_hits_credits');
});

test('hits stay in their workspace, and outlive the lead they made', async () => {
  const { rowId, sheetId, signalId, workspaceId } = await createHitPlace();
  const theirs = await createHitPlace();
  const hit = newHit({ workspaceId, signalId });
  const add = (change: Partial<typeof signalHits.$inferInsert>) =>
    database.insert(signalHits).values({ ...hit, dedupeKey: randomUUID(), ...change });

  await expect(add({ signalId: theirs.signalId })).rejects.toMatchObject({
    cause: { code: '23503' },
  });
  await expect(add({ sheetId: theirs.sheetId, rowId: theirs.rowId })).rejects.toMatchObject({
    cause: { code: '23503' },
  });
  const { sheetId: otherSheetId, rowIds } = await createSheetFixture(database, { workspaceId });
  await add({ sheetId: otherSheetId, rowId: takeFirst(rowIds) });
  await add({ sheetId, rowId });
  await database.delete(sheetRows).where(eq(sheetRows.id, rowId));
  await database.update(sheets).set({ deletedAt: new Date() }).where(eq(sheets.id, otherSheetId));
  expect(await purgeSheet(database, { workspaceId, sheetId: otherSheetId })).toBe(true);

  const kept = await database
    .select({ workspaceId: signalHits.workspaceId, sheetId: signalHits.sheetId })
    .from(signalHits)
    .where(eq(signalHits.signalId, signalId));
  expect(kept).toEqual([
    { workspaceId, sheetId: null },
    { workspaceId, sheetId: null },
  ]);
});

test('an event names its signal, and only an event of a signal does', async () => {
  const { sheetId, workspaceId, signalId } = await createHitPlace();
  const event = { workspaceId, sheetId, kind: 'signal_happened' as const };

  await expect(database.insert(events).values({ ...event, signalId })).resolves.toBeDefined();
  await expectRefusal(database.insert(events).values(event), 'events_signal');
  await expectRefusal(
    database.insert(events).values({ ...event, kind: 'lead_joined_list', signalId }),
    'events_signal',
  );
  await expectRefusal(
    createWorkflow(database, workspaceId, { startSignalId: signalId }),
    'workflows_signal',
  );
  await expect(
    createWorkflow(database, workspaceId, { startKind: 'signal_happens', startSignalId: signalId }),
  ).resolves.toBeDefined();
});

test('remembers once for each person when they last looked', async () => {
  const { workspaceId } = await createPlace();
  const view = { workspaceId, userId: 'user_1', seenAt: new Date() };

  await database.insert(signalViews).values(view);
  await expectRefusal(
    database.insert(signalViews).values(view),
    'signal_views_workspace_id_user_id_pk',
  );
});
