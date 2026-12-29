import { randomBytes } from 'node:crypto';
import { maximumCollectedEvents, maximumEventsPerMonth, maximumSites } from '@swift-wing/shared';
import type { ChangeSite, CreateSite, InstallCheck, Site } from '@swift-wing/shared';
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import {
  collectCounters,
  siteEvents,
  siteOtherHosts,
  sites,
  trackedSignals,
  workspaces,
} from '../schema/index.ts';
import { switchWorkflow } from './automations.ts';
import { startOfMonth } from './store-visit.ts';

const keyLetters = 'abcdefghijklmnopqrstuvwxyz234567';
const keyLength = 24;
const recentDays = 30;
const dayMs = 24 * 60 * 60_000;

type SiteReference = { workspaceId: string; siteId: string };
type SiteRow = typeof sites.$inferSelect;
type Reader = Pick<Database, 'select'>;

export type CreatedSite =
  { status: 'created'; siteId: string } | { status: 'exists' } | { status: 'too_many' };

function createPublicKey() {
  const letters = [...randomBytes(keyLength)].map((byte) => keyLetters[byte % keyLetters.length]);
  return `sw_${letters.join('')}`;
}

function isLiveSite({ siteId, workspaceId }: SiteReference) {
  return and(eq(sites.id, siteId), eq(sites.workspaceId, workspaceId), isNull(sites.deletedAt));
}

export async function createSite(
  database: Database,
  { workspaceId, userId, ...values }: CreateSite & { workspaceId: string; userId: string },
): Promise<CreatedSite> {
  return database.transaction(async (transaction) => {
    await transaction
      .select({ id: workspaces.id })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .for('no key update');
    const own = await transaction
      .select({ domain: sites.domain })
      .from(sites)
      .where(and(eq(sites.workspaceId, workspaceId), isNull(sites.deletedAt)));
    if (own.some(({ domain }) => domain === values.domain)) {
      return { status: 'exists' };
    }
    if (own.length >= maximumSites) {
      return { status: 'too_many' };
    }
    const [site] = await transaction
      .insert(sites)
      .values({ workspaceId, createdBy: userId, publicKey: createPublicKey(), ...values })
      .returning({ id: sites.id });
    if (site === undefined) {
      throw new Error('The website was not saved');
    }
    return { status: 'created', siteId: site.id };
  });
}

function omitMissing({ consent, officeAddresses, quietPaths, readsForms }: ChangeSite) {
  return {
    ...(consent === undefined ? {} : { consent }),
    ...(officeAddresses === undefined ? {} : { officeAddresses }),
    ...(quietPaths === undefined ? {} : { quietPaths }),
    ...(readsForms === undefined ? {} : { readsForms }),
  };
}

export async function changeSite(
  database: Pick<Database, 'update'>,
  { siteId, workspaceId, ...change }: SiteReference & ChangeSite,
): Promise<boolean> {
  const { rowCount } = await database
    .update(sites)
    .set({ ...omitMissing(change), domain: sql`${sites.domain}` })
    .where(isLiveSite({ siteId, workspaceId }));
  return rowCount === 1;
}

async function stopSignals(transaction: Transaction, { siteId, workspaceId }: SiteReference) {
  const stopped = await transaction
    .update(trackedSignals)
    .set({ enabledSince: null, disabledAt: sql`clock_timestamp()` })
    .where(
      and(
        eq(trackedSignals.siteId, siteId),
        eq(trackedSignals.workspaceId, workspaceId),
        isNotNull(trackedSignals.enabledSince),
      ),
    )
    .returning({ workflowId: trackedSignals.workflowId });
  const workflowIds = stopped.flatMap(({ workflowId }) => workflowId ?? []).sort();
  for (const workflowId of workflowIds) {
    await switchWorkflow(transaction, {
      ...{ workspaceId, workflowId, enabled: false },
      findProblems: () => [],
    });
  }
}

export async function deleteSite(
  database: Database,
  { at, ...site }: SiteReference & { at: Date },
): Promise<boolean> {
  return database.transaction(async (transaction) => {
    const { rowCount } = await transaction
      .update(sites)
      .set({ deletedAt: at })
      .where(isLiveSite(site));
    if (rowCount !== 1) {
      return false;
    }
    await stopSignals(transaction, site);
    return true;
  });
}

export async function saveInstallCheck(
  database: Pick<Database, 'update'>,
  { installCheck, ...site }: SiteReference & { installCheck: InstallCheck },
): Promise<void> {
  await database.update(sites).set({ installCheck }).where(isLiveSite(site));
}

async function readSiteFacts(database: Reader, siteIds: readonly string[], at: Date) {
  const ids = [...siteIds];
  const since = new Date(at.getTime() - recentDays * dayMs);
  const [visits, months, hosts, signals] = await Promise.all([
    database
      .select({ siteId: siteEvents.siteId, count: sql<number>`count(*)::int` })
      .from(siteEvents)
      .where(
        and(
          inArray(siteEvents.siteId, ids),
          gte(siteEvents.occurredAt, since),
          siteEvents.startsVisit,
        ),
      )
      .groupBy(siteEvents.siteId),
    database
      .select({ siteId: collectCounters.siteId, count: collectCounters.count })
      .from(collectCounters)
      .where(
        and(
          inArray(collectCounters.siteId, ids),
          eq(collectCounters.kind, 'month'),
          eq(collectCounters.windowStart, startOfMonth(at)),
        ),
      ),
    database
      .select()
      .from(siteOtherHosts)
      .where(and(inArray(siteOtherHosts.siteId, ids), gte(siteOtherHosts.lastSeenAt, since)))
      .orderBy(desc(siteOtherHosts.count), asc(siteOtherHosts.host)),
    database
      .select({ id: trackedSignals.id, name: trackedSignals.name, siteId: trackedSignals.siteId })
      .from(trackedSignals)
      .where(and(inArray(trackedSignals.siteId, ids), isNull(trackedSignals.deletedAt)))
      .orderBy(asc(trackedSignals.name), asc(trackedSignals.id)),
  ]);
  return { visits, months, hosts, signals };
}

function describeSite(
  site: SiteRow,
  { hosts, months, signals, visits }: Awaited<ReturnType<typeof readSiteFacts>>,
): Site {
  const isOfSite = ({ siteId }: { siteId: string | null }) => siteId === site.id;
  const stored = months.find(isOfSite)?.count ?? 0;
  return {
    id: site.id,
    domain: site.domain,
    publicKey: site.publicKey,
    consent: site.consent,
    readsForms: site.readsForms,
    quietPaths: site.quietPaths,
    officeAddresses: site.officeAddresses,
    createdAt: site.createdAt.toISOString(),
    firstVisitAt: site.firstVisitAt?.toISOString() ?? null,
    lastVisitAt: site.lastVisitAt?.toISOString() ?? null,
    check: site.installCheck,
    recentVisits: visits.find(isOfSite)?.count ?? 0,
    isFull: stored > maximumEventsPerMonth - maximumCollectedEvents,
    otherHosts: hosts.filter(isOfSite).map(({ count, host, lastSeenAt }) => ({
      host,
      count,
      lastSeenAt: lastSeenAt.toISOString(),
    })),
    signals: signals.filter(isOfSite).map(({ id, name }) => ({ id, name })),
  };
}

export async function listSites(
  database: Reader,
  { at, siteId, workspaceId }: { workspaceId: string; at: Date; siteId?: string },
): Promise<Site[]> {
  const rows = await database
    .select()
    .from(sites)
    .where(
      and(
        eq(sites.workspaceId, workspaceId),
        isNull(sites.deletedAt),
        siteId === undefined ? undefined : eq(sites.id, siteId),
      ),
    )
    .orderBy(asc(sites.createdAt), asc(sites.id));
  if (rows.length === 0) {
    return [];
  }
  const facts = await readSiteFacts(
    database,
    rows.map(({ id }) => id),
    at,
  );
  return rows.map((row) => describeSite(row, facts));
}
