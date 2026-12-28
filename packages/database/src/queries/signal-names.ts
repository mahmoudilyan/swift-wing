import { describeWatch } from '@swift-wing/shared';
import type { SignalNames, WorkflowOptions } from '@swift-wing/shared';
import { and, eq, gte, isNull, sql } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { sheets, signalHits, sites, trackedSignals } from '../schema/index.ts';
import { byName } from './by-name.ts';
import { usageMonth } from './usage.ts';

type Reader = Pick<Database, 'select'>;

export function monthStart(at: Date) {
  return new Date(`${usageMonth(at)}T00:00:00Z`);
}

export function isOwnSignal(workspaceId: string) {
  return and(eq(trackedSignals.workspaceId, workspaceId), isNull(trackedSignals.deletedAt));
}

export async function readSignalNames(
  database: Reader,
  workspaceId: string,
): Promise<{
  sites: { id: string; domain: string; lastVisitAt: Date | null }[];
  lists: { id: string; name: string }[];
}> {
  const [ownSites, lists] = await Promise.all([
    database
      .select({ id: sites.id, domain: sites.domain, lastVisitAt: sites.lastVisitAt })
      .from(sites)
      .where(and(eq(sites.workspaceId, workspaceId), isNull(sites.deletedAt)))
      .orderBy(sites.domain, sites.id),
    database
      .select({ id: sheets.id, name: sheets.name })
      .from(sheets)
      .where(and(eq(sheets.workspaceId, workspaceId), isNull(sheets.deletedAt)))
      .orderBy(byName(sheets.name), sheets.id),
  ]);
  return { sites: ownSites, lists };
}

export function listSignalNames(database: Reader, workspaceId: string) {
  return database
    .select({ id: trackedSignals.id, name: trackedSignals.name })
    .from(trackedSignals)
    .where(isOwnSignal(workspaceId))
    .orderBy(byName(trackedSignals.name), trackedSignals.id);
}

export async function countMonthlyHits(
  database: Reader,
  { workspaceId, at }: { workspaceId: string; at: Date },
) {
  const companies = (isHeld: boolean) =>
    sql`count(distinct ${signalHits.companyDomain}) filter (where (${signalHits.holdReason} is not null) = ${isHeld})`.mapWith(
      Number,
    );
  const rows = await database
    .select({
      signalId: signalHits.signalId,
      wentIn: companies(false),
      leftOut: companies(true),
    })
    .from(signalHits)
    .where(and(eq(signalHits.workspaceId, workspaceId), gte(signalHits.happenedAt, monthStart(at))))
    .groupBy(signalHits.signalId);
  return new Map(rows.map(({ signalId, ...counts }) => [signalId, counts]));
}

export async function listWorkflowSignals(
  database: Reader,
  { workspaceId, at }: { workspaceId: string; at: Date },
): Promise<WorkflowOptions['signals']> {
  const [found, names, months] = await Promise.all([
    database
      .select({
        id: trackedSignals.id,
        name: trackedSignals.name,
        kind: trackedSignals.kind,
        settings: trackedSignals.settings,
        restDays: trackedSignals.restDays,
        enabledSince: trackedSignals.enabledSince,
      })
      .from(trackedSignals)
      .where(isOwnSignal(workspaceId))
      .orderBy(byName(trackedSignals.name), trackedSignals.id),
    readSignalNames(database, workspaceId) satisfies Promise<SignalNames>,
    countMonthlyHits(database, { workspaceId, at }),
  ]);
  return found.map(({ enabledSince, settings, ...signal }) => ({
    ...signal,
    watches: describeWatch(settings, names),
    enabled: enabledSince !== null,
    month: months.get(signal.id) ?? { wentIn: 0, leftOut: 0 },
  }));
}
