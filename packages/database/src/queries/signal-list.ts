import { describeWatch, shownSignalKinds, signalWatches } from '@swift-wing/shared';
import type { AccountState, SignalKind, SignalOptions, TrackedSignals } from '@swift-wing/shared';
import { and, count, desc, eq, isNotNull, isNull, notExists, sql } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { sheets, sheetStats, trackedSignals, workflows } from '../schema/index.ts';
import { readWorkflowOptions } from './automation-context.ts';
import { sumCredits } from './automation-statistics.ts';
import { byName } from './by-name.ts';
import { findDestination } from './connections.ts';
import { createCheckReader } from './signal-checks.ts';
import { createStopReader } from './signal-money.ts';
import { countMonthlyHits, isOwnSignal, readSignalNames } from './signal-names.ts';
import { selectCompaniesWithoutWebsite, selectListedDomains } from './technology-checks.ts';

type Reader = Pick<Database, 'select' | 'selectDistinct' | 'selectDistinctOn'>;
type Moment = { workspaceId: string; at: Date };

function listOwnSignals(database: Reader, workspaceId: string) {
  return database
    .select({
      signal: trackedSignals,
      workflow: { id: workflows.id, name: workflows.name, enabledSince: workflows.enabledSince },
    })
    .from(trackedSignals)
    .leftJoin(
      workflows,
      and(eq(workflows.id, trackedSignals.workflowId), isNull(workflows.deletedAt)),
    )
    .where(isOwnSignal(workspaceId))
    .orderBy(desc(trackedSignals.createdAt), desc(trackedSignals.id));
}

export async function listTrackedSignals(
  database: Reader,
  { workspaceId, at }: Moment,
): Promise<TrackedSignals> {
  const [found, names, months] = await Promise.all([
    listOwnSignals(database, workspaceId),
    readSignalNames(database, workspaceId),
    countMonthlyHits(database, { workspaceId, at }),
  ]);
  const workflowIds = found.flatMap(({ workflow }) => workflow?.id ?? []);
  const [readStop, credits] = await Promise.all([
    createStopReader(database, { signals: found.map(({ signal }) => signal), at }),
    sumCredits(database, workflowIds, { at }),
  ]);
  const readCheck = await createCheckReader(database, { workspaceId, at, names, readStop });
  const listNames = new Map(names.lists.map(({ id, name }) => [id, name]));
  const signals = found.map(({ signal, workflow }) => {
    const { actions, monthlyLimitMicros, id, kind, mostPerDay, name } = signal;
    const { restDays, settings, sheetId } = signal;
    const month = months.get(id) ?? { wentIn: 0, leftOut: 0 };
    return {
      ...{ actions, monthlyLimitMicros, id, kind, mostPerDay, name, restDays, settings, sheetId },
      watches: describeWatch(settings, names),
      listName: listNames.get(sheetId) ?? null,
      leaveOutSheetIds: signal.leaveOutSheetIds.filter((leftOutId) => listNames.has(leftOutId)),
      leaveOutCustomers: signal.leaveOutCustomers,
      enabled: signal.enabledSince !== null,
      isDetached: signal.detachedAt !== null,
      workflow:
        workflow === null
          ? null
          : { id: workflow.id, name: workflow.name, enabled: workflow.enabledSince !== null },
      check: readCheck(signal),
      thisMonth: month.wentIn,
      heldThisMonth: month.leftOut,
      creditMicros: (credits.get(workflow?.id ?? '')?.micros ?? 0) + readStop(signal).spentMicros,
      createdAt: signal.createdAt.toISOString(),
    };
  });
  return {
    inUse: signals.filter(({ enabled }) => enabled).length,
    creditMicros: signals.reduce((total, { creditMicros }) => total + creditMicros, 0),
    signals,
  };
}

function countInUse(database: Reader, workspaceId: string) {
  return database
    .select({ kind: trackedSignals.kind, total: count() })
    .from(trackedSignals)
    .where(and(isOwnSignal(workspaceId), isNotNull(trackedSignals.enabledSince)))
    .groupBy(trackedSignals.kind);
}

async function listPlaces(database: Reader, workspaceId: string) {
  const own = and(eq(sheets.workspaceId, workspaceId), isNull(sheets.deletedAt));
  const listed = sql`${selectListedDomains(own)} as listed`;
  const unnamed = sql`${selectCompaniesWithoutWebsite(own)} as listed`;
  const [lists, companies, withoutWebsite] = await Promise.all([
    database
      .select({
        id: sheets.id,
        name: sheets.name,
        live: sheets.isLive,
        leadCount: sql`coalesce(${sheetStats.leadCount}, 0)`.mapWith(Number),
      })
      .from(sheets)
      .leftJoin(sheetStats, eq(sheetStats.sheetId, sheets.id))
      .where(own)
      .orderBy(byName(sheets.name), sheets.id),
    database
      .select({ sheetId: sql<string>`listed.sheet_id`, total: count() })
      .from(listed)
      .groupBy(sql`listed.sheet_id`),
    database
      .select({ sheetId: sql<string>`listed.sheet_id`, total: count() })
      .from(unnamed)
      .groupBy(sql`listed.sheet_id`),
  ]);
  const totals = new Map(companies.map(({ sheetId, total }) => [sheetId, total]));
  const others = new Map(withoutWebsite.map(({ sheetId, total }) => [sheetId, total]));
  return lists.map((list) => ({
    ...list,
    companyCount: totals.get(list.id) ?? 0,
    withoutWebsite: others.get(list.id) ?? 0,
  }));
}

function listStartable(database: Reader, workspaceId: string) {
  const owner = database
    .select({ id: trackedSignals.id })
    .from(trackedSignals)
    .where(and(isOwnSignal(workspaceId), eq(trackedSignals.workflowId, workflows.id)));
  return database
    .select({
      id: workflows.id,
      name: workflows.name,
      enabled: sql`${workflows.enabledSince} is not null`.mapWith(Boolean),
    })
    .from(workflows)
    .where(
      and(
        eq(workflows.workspaceId, workspaceId),
        eq(workflows.startKind, 'signal_happens'),
        isNull(workflows.deletedAt),
        notExists(owner),
      ),
    )
    .orderBy(byName(workflows.name), workflows.id);
}

type Lists = SignalOptions['lists'];
type Places = { lists: Lists; siteCount: number; calendly: AccountState };

function findNeed(kind: SignalKind, { calendly, lists, siteCount }: Places) {
  const watches = signalWatches[kind];
  if (watches === 'list') {
    return lists.length === 0 ? 'list' : null;
  }
  if (watches === 'website' && siteCount === 0) {
    return 'website';
  }
  if (watches === 'account' && calendly !== 'connected' && calendly !== 'signed_out') {
    return calendly === 'not_set_up' ? 'server' : 'calendly';
  }
  return lists.every(({ live }) => live) ? 'list' : null;
}

export async function readSignalOptions(
  database: Reader,
  request: Parameters<typeof readWorkflowOptions>[1],
) {
  const { workspaceId } = request;
  const [shared, names, inUse, lists, startable, calendly] = await Promise.all([
    readWorkflowOptions(database, request),
    readSignalNames(database, workspaceId),
    countInUse(database, workspaceId),
    listPlaces(database, workspaceId),
    listStartable(database, workspaceId),
    findDestination(database, { ...request, platform: 'calendly' }),
  ]);
  const places = { lists, siteCount: names.sites.length, calendly: calendly.state };
  const { accounts, ads, audiences, find, isSample, plan, webhooks } = shared;
  return {
    ...{ accounts, ads, audiences, find, isSample, lists, plan, webhooks },
    kinds: shownSignalKinds.map((kind) => ({
      kind,
      needs: findNeed(kind, places),
      inUse: inUse.find((row) => row.kind === kind)?.total ?? 0,
    })),
    sites: names.sites.map(({ lastVisitAt, ...site }) => ({
      ...site,
      lastVisitAt: lastVisitAt?.toISOString() ?? null,
    })),
    workflows: startable,
  };
}
