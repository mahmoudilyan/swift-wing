import { toCredits } from '@swift-wing/shared';
import type { SignalCheck, SignalKind } from '@swift-wing/shared';
import { and, count, desc, eq, gte, isNotNull, max, min, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import {
  calendlySubscriptions,
  connections,
  fundingCompanies,
  signalHits,
  signalSchedules,
  siteChecks,
  trackedSignals,
} from '../schema/index.ts';
import { findHubspotReader } from './hubspot-account.ts';
import { isLiveConnection } from './live-connection.ts';
import type { createStopReader } from './signal-money.ts';
import type { readSignalNames } from './signal-names.ts';
import { hitState, listHitSteps, readOutcome } from './signal-outcomes.ts';
import { listSilentSites } from './silent-sites.ts';
import { selectWatchedDomains } from './technology-checks.ts';
import { selectWatchedCompanies } from './watched-companies.ts';

type Reader = Pick<Database, 'select' | 'selectDistinctOn'>;
type Moment = { workspaceId: string; at: Date };
type Signal = typeof trackedSignals.$inferSelect;
type Names = Awaited<ReturnType<typeof readSignalNames>>;
type CompanyChecks = {
  table: typeof fundingCompanies | typeof siteChecks;
  checkedAt: typeof fundingCompanies.searchedAt | typeof siteChecks.checkedAt;
  watched: SQL;
};
type CompanyCounts = { total: number; done: number; checkedAt: Date | null };
type StopReader = Awaited<ReturnType<typeof createStopReader>>;

const dayMs = 24 * 60 * 60_000;
const checkedByCompany: ReadonlySet<SignalKind> = new Set(['funding_raised', 'technology_changed']);
const failuresShownForMs = 30 * dayMs;
const silentAfterMs = 60 * 60_000;

async function listFailures(database: Reader, { workspaceId, at }: Moment) {
  const isFailed = and(
    eq(signalHits.workspaceId, workspaceId),
    gte(signalHits.createdAt, new Date(at.getTime() - failuresShownForMs)),
    sql`${hitState} = 'failed'`,
  );
  const [totals, latest] = await Promise.all([
    database
      .select({ signalId: signalHits.signalId, count: count() })
      .from(signalHits)
      .where(isFailed)
      .groupBy(signalHits.signalId),
    database
      .selectDistinctOn([signalHits.signalId], {
        signalId: signalHits.signalId,
        eventId: signalHits.eventId,
        holdReason: signalHits.holdReason,
      })
      .from(signalHits)
      .where(isFailed)
      .orderBy(signalHits.signalId, desc(signalHits.createdAt), desc(signalHits.id)),
  ]);
  const stepsOf = await listHitSteps(database, latest);
  return new Map(
    latest.map(({ signalId, ...hit }) => {
      const outcome = readOutcome({ ...hit, state: 'failed' }, stepsOf(hit.eventId));
      const total = totals.find((row) => row.signalId === signalId)?.count ?? 1;
      return [signalId, { outcome, total }];
    }),
  );
}

async function countCompanies(
  database: Reader,
  { table, checkedAt, watched }: CompanyChecks,
): Promise<Map<string, CompanyCounts>> {
  const rows = await database
    .select({
      signalId: sql<string>`watched.signal_id`,
      total: count(),
      done: count(checkedAt),
      checkedAt: max(checkedAt),
    })
    .from(sql`${watched} as watched`)
    .leftJoin(table, sql`${table.domain} = watched.domain`)
    .groupBy(sql`watched.signal_id`);
  return new Map(rows.map(({ signalId, ...counts }) => [signalId, counts]));
}

async function countCheckedCompanies(database: Reader, workspaceId: string) {
  const own = eq(trackedSignals.workspaceId, workspaceId);
  const isFunding = and(own, eq(trackedSignals.kind, 'funding_raised'));
  const [websites, news] = await Promise.all([
    countCompanies(database, {
      ...{ table: siteChecks, checkedAt: siteChecks.checkedAt },
      watched: selectWatchedDomains(own),
    }),
    countCompanies(database, {
      ...{ table: fundingCompanies, checkedAt: fundingCompanies.searchedAt },
      watched: selectWatchedCompanies(isFunding),
    }),
  ]);
  return new Map([...websites, ...news]);
}

async function listCheckTimes(database: Reader, workspaceId: string) {
  const rows = await database
    .select({ signalId: signalSchedules.signalId, checkedAt: signalSchedules.checkedAt })
    .from(signalSchedules)
    .innerJoin(trackedSignals, eq(trackedSignals.id, signalSchedules.signalId))
    .where(eq(trackedSignals.workspaceId, workspaceId));
  return new Map(rows.map(({ signalId, checkedAt }) => [signalId, checkedAt]));
}

async function readCalendly(database: Reader, workspaceId: string) {
  const [found] = await database
    .select({
      signedOutAt: connections.signedOutAt,
      refusedAt: calendlySubscriptions.refusedAt,
      externalId: calendlySubscriptions.externalId,
      heardUntil: calendlySubscriptions.heardUntil,
    })
    .from(connections)
    .leftJoin(calendlySubscriptions, eq(calendlySubscriptions.connectionId, connections.id))
    .where(
      and(
        eq(connections.workspaceId, workspaceId),
        eq(connections.platform, 'calendly'),
        isLiveConnection,
      ),
    );
  return found;
}

async function readCustomerCheck(database: Reader, { workspaceId, at }: Moment) {
  const [reader, rows] = await Promise.all([
    findHubspotReader(database, { workspaceId }),
    database
      .select({
        signalId: signalHits.signalId,
        total: count(),
        since: min(signalHits.waitingSince),
      })
      .from(signalHits)
      .where(and(eq(signalHits.workspaceId, workspaceId), isNotNull(signalHits.waitingSince)))
      .groupBy(signalHits.signalId),
  ]);
  const silentSince = new Date(at.getTime() - silentAfterMs);
  const waiting = rows.map(({ signalId, since, total }) => {
    const isSilent = since !== null && since <= silentSince;
    return [signalId, { total, isSilent }] as const;
  });
  return { reader, waiting: new Map(waiting) };
}

async function readCheckFacts(database: Reader, moment: Moment) {
  const [failures, companies, silent, checkTimes, calendly, customers] = await Promise.all([
    listFailures(database, moment),
    countCheckedCompanies(database, moment.workspaceId),
    listSilentSites(database, moment),
    listCheckTimes(database, moment.workspaceId),
    readCalendly(database, moment.workspaceId),
    readCustomerCheck(database, moment),
  ]);
  const silentIds = new Set(silent.map(({ id }) => id));
  return { failures, companies, checkTimes, calendly, customers, silentIds };
}

type CheckFacts = Awaited<ReturnType<typeof readCheckFacts>> & {
  names: Names;
  readStop: StopReader;
};

function describeStop(signal: Signal, { readStop }: CheckFacts): SignalCheck | undefined {
  const { reason, spentMicros } = readStop(signal);
  if (reason === null) {
    return undefined;
  }
  return reason === 'no_credits'
    ? { state: 'no_credits' }
    : { state: 'limit_reached', credits: toCredits({ spentMicros, allowanceMicros: null }).used };
}

function describeFailing({ id }: Signal, { failures }: CheckFacts): SignalCheck | undefined {
  const failure = failures.get(id);
  if (failure?.outcome.state !== 'failed') {
    return undefined;
  }
  const { action, code, detail } = failure.outcome;
  return { state: 'failing', count: failure.total, action, code, detail };
}

function describeSite({ siteId }: Signal, { names, silentIds }: CheckFacts): SignalCheck {
  const site = names.sites.find(({ id }) => id === siteId);
  const lastVisitAt = site?.lastVisitAt?.toISOString();
  if (site === undefined || lastVisitAt === undefined) {
    return { state: 'waiting_for_script' };
  }
  return { state: silentIds.has(site.id) ? 'silent' : 'live', lastVisitAt };
}

function describeCompanies({ id }: Signal, { companies }: CheckFacts): SignalCheck {
  const { checkedAt, done, total } = companies.get(id) ?? { checkedAt: null, done: 0, total: 0 };
  return checkedAt === null || done < total
    ? { state: 'checking', done, total }
    : { state: 'checked', at: checkedAt.toISOString() };
}

function describeAccount({ kind }: Signal, { calendly }: CheckFacts): SignalCheck | undefined {
  if (kind !== 'meeting' || calendly === undefined) {
    return undefined;
  }
  const { refusedAt, signedOutAt } = calendly;
  if (signedOutAt !== null) {
    return { state: 'account_signed_out', since: signedOutAt.toISOString() };
  }
  return refusedAt === null ? undefined : { state: 'account_refused' };
}

function describeCustomers(signal: Signal, { customers }: CheckFacts): SignalCheck | undefined {
  const { reader, waiting } = customers;
  const { isSilent, total } = waiting.get(signal.id) ?? { isSilent: false, total: 0 };
  if (!signal.leaveOutCustomers) {
    return undefined;
  }
  if (reader.obstacle === null) {
    return isSilent ? { state: 'hubspot_silent', waiting: total } : undefined;
  }
  return {
    state: 'hubspot_not_ready',
    obstacle: reader.obstacle,
    since: readTime(reader.signedOutAt),
    waiting: total,
  };
}

function describeMeetings({ calendly }: CheckFacts): SignalCheck {
  const isHeard = calendly?.externalId != null;
  return { state: 'watching', checkedAt: isHeard ? readTime(calendly.heardUntil) : null };
}

function readTime(at: Date | null | undefined) {
  return at?.toISOString() ?? null;
}

function describeRunning(signal: Signal, facts: CheckFacts): SignalCheck {
  if (signal.siteId !== null) {
    return describeSite(signal, facts);
  }
  if (signal.kind === 'meeting') {
    return describeMeetings(facts);
  }
  return checkedByCompany.has(signal.kind)
    ? describeCompanies(signal, facts)
    : { state: 'watching', checkedAt: readTime(facts.checkTimes.get(signal.id)) };
}

function describeMissing(signal: Signal, facts: CheckFacts): SignalCheck | undefined {
  const { sheetId, siteId } = signal;
  const { lists, sites } = facts.names;
  if (siteId !== null && !sites.some(({ id }) => id === siteId)) {
    return { state: 'site_deleted' };
  }
  if (signal.kind === 'meeting' && facts.calendly === undefined) {
    return { state: 'account_missing' };
  }
  return lists.some(({ id }) => id === sheetId) ? undefined : { state: 'list_deleted' };
}

function describeOff({ disabledAt, enabledSince }: Signal): SignalCheck | undefined {
  return enabledSince === null ? { state: 'off', since: readTime(disabledAt) } : undefined;
}

function describeCheck(signal: Signal, facts: CheckFacts): SignalCheck {
  return (
    describeMissing(signal, facts) ??
    describeOff(signal) ??
    describeStop(signal, facts) ??
    describeAccount(signal, facts) ??
    describeCustomers(signal, facts) ??
    describeFailing(signal, facts) ??
    describeRunning(signal, facts)
  );
}

export async function createCheckReader(
  database: Reader,
  { names, readStop, ...moment }: Moment & { names: Names; readStop: StopReader },
): Promise<(signal: Signal) => SignalCheck> {
  const facts = { ...(await readCheckFacts(database, moment)), names, readStop };
  return (signal) => describeCheck(signal, facts);
}
