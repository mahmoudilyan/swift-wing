import { and, eq, inArray, isNotNull, isNull, lt, notExists, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import {
  collectCounters,
  siteEvents,
  siteOtherHosts,
  sites,
  siteVisitors,
  trackedSignals,
} from '../schema/index.ts';

const batchSize = 5000;

async function repeat(deleteBatch: () => Promise<{ rowCount: number | null }>) {
  let total = 0;
  for (;;) {
    const count = (await deleteBatch()).rowCount ?? 0;
    total += count;
    if (count < batchSize) {
      return total;
    }
  }
}

function pickBatch(
  database: Database,
  table: typeof collectCounters | typeof siteEvents | typeof siteVisitors,
  condition: SQL | undefined,
) {
  return database
    .select({ row: sql`ctid` })
    .from(table)
    .where(condition)
    .limit(batchSize);
}

export async function purgeVisits(
  database: Database,
  { visitsBefore, unnamedBefore }: { visitsBefore: Date; unnamedBefore: Date },
): Promise<number> {
  const isOldVisitor = or(
    lt(siteVisitors.lastSeenAt, visitsBefore),
    and(isNull(siteVisitors.companyDomain), lt(siteVisitors.lastSeenAt, unnamedBefore)),
  );
  const isOldEvent = or(
    lt(siteEvents.receivedAt, visitsBefore),
    and(isNull(siteEvents.companyDomain), lt(siteEvents.receivedAt, unnamedBefore)),
  );
  const removedEvents = await repeat(() =>
    database
      .delete(siteEvents)
      .where(inArray(sql`${siteEvents}.ctid`, pickBatch(database, siteEvents, isOldEvent))),
  );
  await repeat(() =>
    database
      .delete(siteVisitors)
      .where(
        and(
          isOldVisitor,
          inArray(sql`${siteVisitors}.ctid`, pickBatch(database, siteVisitors, isOldVisitor)),
        ),
      ),
  );
  await database.delete(siteOtherHosts).where(lt(siteOtherHosts.lastSeenAt, visitsBefore));
  return removedEvents;
}

export async function purgeCollectCounters(
  database: Database,
  { minutesBefore, monthsBefore }: { minutesBefore: Date; monthsBefore: Date },
): Promise<void> {
  const isOld = or(
    and(
      inArray(collectCounters.kind, ['site', 'visitor', 'other_host']),
      lt(collectCounters.windowStart, minutesBefore),
    ),
    lt(collectCounters.windowStart, monthsBefore),
  );
  await repeat(() =>
    database
      .delete(collectCounters)
      .where(inArray(sql`${collectCounters}.ctid`, pickBatch(database, collectCounters, isOld))),
  );
}

export async function purgeSites(database: Database, { before }: { before: Date }): Promise<void> {
  const isRemoved = and(isNotNull(sites.deletedAt), lt(sites.deletedAt, before));
  const removed = database.select({ id: sites.id }).from(sites).where(isRemoved);
  await database.delete(siteVisitors).where(inArray(siteVisitors.siteId, removed));
  await database.delete(siteOtherHosts).where(inArray(siteOtherHosts.siteId, removed));
  const itsSignals = database
    .select({ id: trackedSignals.id })
    .from(trackedSignals)
    .where(eq(trackedSignals.siteId, sites.id));
  await database.delete(sites).where(and(isRemoved, notExists(itsSignals)));
}
