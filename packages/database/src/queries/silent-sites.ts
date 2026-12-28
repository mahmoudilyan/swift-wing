import { and, eq, gte, isNull, lt, sql } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { siteEvents, sites } from '../schema/index.ts';
import { isOneOf } from './id-lists.ts';

const minuteMs = 60_000;
const hourMs = 60 * minuteMs;
const shortestSilenceMs = 2 * hourMs;
const daysCompared = 14;
const fewestVisits = 20;
const longerThanUsual = 1.5;

export type SilentSite = {
  id: string;
  domain: string;
  lastVisitAt: string;
  usualMinutes: number;
};

export async function listSilentSites(
  database: Pick<Database, 'select'>,
  { workspaceId, at }: { workspaceId: string; at: Date },
): Promise<SilentSite[]> {
  const quiet = await database
    .select({ id: sites.id, domain: sites.domain, lastVisitAt: sites.lastVisitAt })
    .from(sites)
    .where(
      and(
        eq(sites.workspaceId, workspaceId),
        isNull(sites.deletedAt),
        lt(sites.lastVisitAt, new Date(at.getTime() - shortestSilenceMs)),
      ),
    )
    .orderBy(sites.domain, sites.id);
  if (quiet.length === 0) {
    return [];
  }
  const visits = database
    .select({
      siteId: siteEvents.siteId,
      seconds:
        sql<number>`extract(epoch from ${siteEvents.occurredAt} - lag(${siteEvents.occurredAt})
          over (partition by ${siteEvents.siteId} order by ${siteEvents.occurredAt}))`.as(
          'seconds',
        ),
    })
    .from(siteEvents)
    .innerJoin(sites, eq(sites.id, siteEvents.siteId))
    .where(
      and(
        isOneOf(
          siteEvents.siteId,
          quiet.map(({ id }) => id),
        ),
        siteEvents.startsVisit,
        gte(siteEvents.occurredAt, sql`${sites.lastVisitAt} - ${daysCompared} * interval '1 day'`),
      ),
    )
    .as('visits');
  const gaps = await database
    .select({
      siteId: visits.siteId,
      count: sql`count(${visits.seconds})`.mapWith(Number),
      usual: sql`coalesce(avg(${visits.seconds}), 0)`.mapWith(Number),
      longest: sql`coalesce(max(${visits.seconds}), 0)`.mapWith(Number),
    })
    .from(visits)
    .groupBy(visits.siteId);
  return quiet.flatMap(({ lastVisitAt, ...site }) => {
    const gap = gaps.find(({ siteId }) => siteId === site.id);
    const silentMs = at.getTime() - (lastVisitAt?.getTime() ?? at.getTime());
    return lastVisitAt === null ||
      gap === undefined ||
      gap.count < fewestVisits ||
      silentMs <= gap.longest * 1000 * longerThanUsual
      ? []
      : [
          {
            ...site,
            lastVisitAt: lastVisitAt.toISOString(),
            usualMinutes: Math.max(1, Math.round(gap.usual / 60)),
          },
        ];
  });
}
