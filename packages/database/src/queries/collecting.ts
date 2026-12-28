import type { SiteConsent } from '@swift-wing/shared';
import { and, eq, isNull, lt, sql } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { collectCounters, siteOtherHosts, sites, workspaces } from '../schema/index.ts';

const minuteMs = 60_000;
const messagesPerMinute = { site: 1200, visitor: 60, other_host: 60 };
const mostOtherHosts = 20;

export type CollectingSite = {
  siteId: string;
  workspaceId: string;
  domain: string;
  consent: SiteConsent;
  readsForms: boolean;
  quietPaths: string[];
  officeAddresses: string[];
};

export async function findCollectingSite(
  database: Pick<Database, 'select'>,
  publicKey: string,
): Promise<CollectingSite | undefined> {
  const [site] = await database
    .select({
      siteId: sites.id,
      workspaceId: sites.workspaceId,
      domain: sites.domain,
      consent: sites.consent,
      readsForms: sites.readsForms,
      quietPaths: sites.quietPaths,
      officeAddresses: sites.officeAddresses,
    })
    .from(sites)
    .innerJoin(workspaces, eq(workspaces.id, sites.workspaceId))
    .where(
      and(eq(sites.publicKey, publicKey), isNull(sites.deletedAt), isNull(workspaces.deletedAt)),
    );
  return site;
}

type MessageCount = { siteId: string; subject: string; at: Date };

async function countUpTo(
  database: Database,
  kind: keyof typeof messagesPerMinute,
  { at, siteId, subject }: MessageCount,
) {
  const windowStart = new Date(Math.floor(at.getTime() / minuteMs) * minuteMs);
  const counted = await database
    .insert(collectCounters)
    .values({ siteId, kind, subject, windowStart, count: 1 })
    .onConflictDoUpdate({
      target: [
        collectCounters.siteId,
        collectCounters.kind,
        collectCounters.subject,
        collectCounters.windowStart,
      ],
      set: { count: sql`${collectCounters.count} + 1` },
      setWhere: lt(collectCounters.count, messagesPerMinute[kind]),
    })
    .returning({ count: collectCounters.count });
  return counted.length > 0;
}

export async function countMessage(
  database: Database,
  { at, siteId, visitorId }: { siteId: string; visitorId: string; at: Date },
): Promise<boolean> {
  return (
    (await countUpTo(database, 'site', { siteId, subject: '', at })) &&
    (await countUpTo(database, 'visitor', { siteId, subject: visitorId, at }))
  );
}

export async function countOtherHost(
  database: Database,
  { at, host, siteId }: { siteId: string; host: string; at: Date },
): Promise<void> {
  if (!(await countUpTo(database, 'other_host', { siteId, subject: '', at }))) {
    return;
  }
  const { rowCount } = await database
    .update(siteOtherHosts)
    .set({ count: sql`${siteOtherHosts.count} + 1`, lastSeenAt: at })
    .where(and(eq(siteOtherHosts.siteId, siteId), eq(siteOtherHosts.host, host)));
  if (rowCount !== 0) {
    return;
  }
  const known = await database.$count(siteOtherHosts, eq(siteOtherHosts.siteId, siteId));
  if (known < mostOtherHosts) {
    await database
      .insert(siteOtherHosts)
      .values({ siteId, host, lastSeenAt: at })
      .onConflictDoNothing();
  }
}
