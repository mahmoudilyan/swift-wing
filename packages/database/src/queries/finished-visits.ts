import { and, asc, eq, exists, gte, inArray, isNotNull, isNull, lte, or } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { siteEvents, sites, siteVisitors, workspaces } from '../schema/index.ts';

const minuteMs = 60_000;
export const visitEndsAfterMs = 5 * minuteMs;
export const longestVisitWaitMs = 30 * minuteMs;

export type FinishedVisit = {
  workspaceId: string;
  siteId: string;
  companyDomain: string;
  visitorIds: string[];
  since: Date;
};

export type SiteEvent = {
  id: string;
  visitorId: string;
  kind: 'page' | 'form' | 'identify';
  path: string | null;
  pageKey: string | null;
  title: string | null;
  seconds: number | null;
  email: string | null;
  personName: string | null;
  companyName: string | null;
  occurredAt: Date;
};

export async function takeFinishedVisits(
  transaction: Transaction,
  { at, limit }: { at: Date; limit: number },
): Promise<FinishedVisit[]> {
  const before = (ms: number) => new Date(at.getTime() - ms);
  const isSiteLive = exists(
    transaction
      .select({ id: sites.id })
      .from(sites)
      .innerJoin(workspaces, eq(workspaces.id, sites.workspaceId))
      .where(
        and(
          eq(sites.id, siteVisitors.siteId),
          isNull(sites.deletedAt),
          isNull(workspaces.deletedAt),
        ),
      ),
  );
  const taken = await transaction
    .select({
      workspaceId: siteVisitors.workspaceId,
      siteId: siteVisitors.siteId,
      visitorId: siteVisitors.visitorId,
      since: siteVisitors.pendingSince,
    })
    .from(siteVisitors)
    .where(
      and(
        isNotNull(siteVisitors.pendingSince),
        or(
          lte(siteVisitors.lastSeenAt, before(visitEndsAfterMs)),
          lte(siteVisitors.pendingSince, before(longestVisitWaitMs)),
        ),
        isSiteLive,
      ),
    )
    .orderBy(asc(siteVisitors.pendingSince))
    .limit(limit)
    .for('no key update', { of: siteVisitors, skipLocked: true });
  if (taken.length === 0) {
    return [];
  }
  const isTaken = or(
    ...taken.map(({ siteId, visitorId }) =>
      and(eq(siteVisitors.siteId, siteId), eq(siteVisitors.visitorId, visitorId)),
    ),
  );
  const companies = await transaction
    .selectDistinct({
      siteId: siteEvents.siteId,
      visitorId: siteEvents.visitorId,
      companyDomain: siteEvents.companyDomain,
    })
    .from(siteEvents)
    .innerJoin(
      siteVisitors,
      and(
        eq(siteVisitors.siteId, siteEvents.siteId),
        eq(siteVisitors.visitorId, siteEvents.visitorId),
      ),
    )
    .where(
      and(
        isTaken,
        isNotNull(siteEvents.companyDomain),
        gte(siteEvents.receivedAt, siteVisitors.pendingSince),
      ),
    )
    .orderBy(asc(siteEvents.siteId), asc(siteEvents.companyDomain), asc(siteEvents.visitorId));
  await transaction.update(siteVisitors).set({ pendingSince: null }).where(isTaken);
  return groupByCompany(taken, companies);
}

type TakenVisitor = { workspaceId: string; siteId: string; visitorId: string; since: Date | null };
type VisitorCompany = { siteId: string; visitorId: string; companyDomain: string | null };

function groupByCompany(taken: readonly TakenVisitor[], companies: readonly VisitorCompany[]) {
  const groups = new Map<string, FinishedVisit>();
  for (const { companyDomain, siteId, visitorId } of companies) {
    const visitor = taken.find((one) => one.siteId === siteId && one.visitorId === visitorId);
    if (companyDomain === null || visitor?.since == null) {
      continue;
    }
    const { since, workspaceId } = visitor;
    const key = `${siteId} ${companyDomain}`;
    const group = groups.get(key) ?? { workspaceId, siteId, companyDomain, visitorIds: [], since };
    group.visitorIds.push(visitorId);
    group.since = since < group.since ? since : group.since;
    groups.set(key, group);
  }
  return [...groups.values()];
}

type EventRange = { siteId: string; since: Date; until?: Date };

const eventColumns = {
  id: siteEvents.id,
  visitorId: siteEvents.visitorId,
  kind: siteEvents.kind,
  path: siteEvents.path,
  pageKey: siteEvents.pageKey,
  title: siteEvents.title,
  seconds: siteEvents.seconds,
  email: siteEvents.email,
  personName: siteEvents.personName,
  companyName: siteEvents.companyName,
  occurredAt: siteEvents.occurredAt,
};

function isInRange({ siteId, since, until }: EventRange) {
  return and(
    eq(siteEvents.siteId, siteId),
    gte(siteEvents.occurredAt, since),
    until === undefined ? undefined : lte(siteEvents.occurredAt, until),
  );
}

export async function listCompanyEvents(
  database: Pick<Database, 'select'>,
  { companyDomain, limit = 1000, ...range }: EventRange & { companyDomain: string; limit?: number },
): Promise<SiteEvent[]> {
  return database
    .select(eventColumns)
    .from(siteEvents)
    .where(and(isInRange(range), eq(siteEvents.companyDomain, companyDomain)))
    .orderBy(asc(siteEvents.occurredAt), asc(siteEvents.id))
    .limit(limit);
}

export async function listNamedEvents(
  database: Pick<Database, 'select'>,
  { limit = 10_000, ...range }: EventRange & { limit?: number },
): Promise<(SiteEvent & { companyDomain: string })[]> {
  const rows = await database
    .select({ ...eventColumns, companyDomain: siteEvents.companyDomain })
    .from(siteEvents)
    .where(and(isInRange(range), isNotNull(siteEvents.companyDomain)))
    .orderBy(asc(siteEvents.companyDomain), asc(siteEvents.occurredAt), asc(siteEvents.id))
    .limit(limit);
  return rows.flatMap(({ companyDomain, ...event }) =>
    companyDomain === null ? [] : [{ ...event, companyDomain }],
  );
}

export async function countUnnamedVisits(
  database: Pick<Database, '$count' | 'select'>,
  { workspaceId, since }: { workspaceId: string; since: Date },
): Promise<number> {
  const own = database
    .select({ id: sites.id })
    .from(sites)
    .where(and(eq(sites.workspaceId, workspaceId), isNull(sites.deletedAt)));
  return database.$count(
    siteEvents,
    and(
      inArray(siteEvents.siteId, own),
      gte(siteEvents.occurredAt, since),
      siteEvents.startsVisit,
      isNull(siteEvents.companyDomain),
    ),
  );
}
