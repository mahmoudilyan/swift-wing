import { dayMs, findVisitWindows, matchesPath } from '@swift-wing/shared';
import type { PageRule, PageView, SignalSettings, VisitWindow } from '@swift-wing/shared';
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, max, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { signalHits, siteEvents, siteVisitors, trackedSignals } from '../schema/index.ts';
import { takeFinishedVisits } from './finished-visits.ts';
import type { FinishedVisit } from './finished-visits.ts';
import { lockSignalsInOrder, recordHit } from './signal-hits.ts';
import type { NewHit, RecordedHit } from './signal-hits.ts';

type Signal = Awaited<ReturnType<typeof lockSignalsInOrder>>[number];
type SettingsOf<Kind extends SignalSettings['kind']> = Extract<SignalSettings, { kind: Kind }>;
type Occasion = { signal: Signal; visit: FinishedVisit; at: Date };

export type VisitHits = {
  taken: number;
  recorded: number;
  started: number;
  errors: unknown[];
};

const clockSlackMs = 10 * 60_000;
const daysLookedBack = 30;
const mostViews = 10_000;
const mostForms = 100;
const giveUpAfterMs = dayMs;

function listSignalsOf(transaction: Transaction, visits: readonly FinishedVisit[]) {
  const siteIds = [...new Set(visits.map(({ siteId }) => siteId))];
  return transaction
    .select({ id: trackedSignals.id })
    .from(trackedSignals)
    .where(
      and(
        inArray(trackedSignals.siteId, siteIds),
        isNotNull(trackedSignals.enabledSince),
        isNull(trackedSignals.deletedAt),
      ),
    );
}

async function findCountedUntil(transaction: Transaction, signalId: string, domain: string) {
  const [last] = await transaction
    .select({ until: max(signalHits.countedUntil) })
    .from(signalHits)
    .where(and(eq(signalHits.signalId, signalId), eq(signalHits.companyDomain, domain)));
  return last?.until ?? null;
}

function latest(dates: readonly (Date | null)[]) {
  return new Date(Math.max(...dates.map((date) => date?.getTime() ?? 0)));
}

async function listViews(
  transaction: Transaction,
  { siteId, companyDomain }: FinishedVisit,
  since: Date,
): Promise<PageView[]> {
  const views = await transaction
    .select({
      visitorId: siteEvents.visitorId,
      path: siteEvents.path,
      title: siteEvents.title,
      at: siteEvents.occurredAt,
    })
    .from(siteEvents)
    .where(
      and(
        eq(siteEvents.siteId, siteId),
        eq(siteEvents.companyDomain, companyDomain),
        eq(siteEvents.kind, 'page'),
        gte(siteEvents.occurredAt, since),
      ),
    )
    .orderBy(desc(siteEvents.occurredAt), desc(siteEvents.id))
    .limit(mostViews);
  return views.map(({ path, title, ...view }) => ({
    ...view,
    path: path ?? '/',
    title: title ?? '',
  }));
}

async function findMainVisitor(
  transaction: Transaction,
  { siteId, companyDomain }: FinishedVisit,
  views: readonly PageView[],
) {
  const counts = [...Map.groupBy(views, ({ visitorId }) => visitorId)]
    .toSorted(([, left], [, right]) => right.length - left.length)
    .map(([visitorId]) => visitorId);
  const visitors = await transaction
    .select()
    .from(siteVisitors)
    .where(
      and(
        eq(siteVisitors.siteId, siteId),
        inArray(siteVisitors.visitorId, counts),
        eq(siteVisitors.companyDomain, companyDomain),
      ),
    )
    .orderBy(asc(siteVisitors.visitorId));
  return counts.flatMap((id) => visitors.find(({ visitorId }) => visitorId === id) ?? []).at(0);
}

function readWindowViews(views: readonly PageView[], rule: PageRule, { startedAt }: VisitWindow) {
  const from = startedAt.getTime();
  const until = from + rule.withinDays * dayMs;
  return views.filter(
    ({ at, path }) =>
      at.getTime() >= from && at.getTime() < until && matchesPath(path, rule.pathContains),
  );
}

async function describePageHits(
  transaction: Transaction,
  { signal, visit, at }: Occasion,
  rule: SettingsOf<'page_viewed'>,
): Promise<NewHit[]> {
  const { companyDomain, workspaceId, since } = visit;
  const after = latest([
    signal.enabledSince,
    await findCountedUntil(transaction, signal.id, companyDomain),
    new Date(since.getTime() - daysLookedBack * dayMs),
  ]);
  const views = await listViews(transaction, visit, after);
  const hits: NewHit[] = [];
  for (const window of findVisitWindows(views, rule, after)) {
    const visitor = await findMainVisitor(transaction, visit, readWindowViews(views, rule, window));
    hits.push({
      ...{ workspaceId, signalId: signal.id, at, facts: window.facts },
      dedupeKey: `${companyDomain} ${window.startedAt.toISOString()}`,
      happenedAt: window.happenedAt,
      countedUntil: new Date(window.startedAt.getTime() + rule.withinDays * dayMs),
      company: { domain: companyDomain, name: visitor?.companyName ?? '' },
      person: visitor?.email == null ? null : { name: visitor.personName, email: visitor.email },
      source: visitor?.identifiedBy ?? 'script',
    });
  }
  return hits;
}

async function describeFormHits(
  transaction: Transaction,
  { signal, visit, at }: Occasion,
  { pathContains }: SettingsOf<'form_sent'>,
): Promise<NewHit[]> {
  const { companyDomain, siteId, since, workspaceId } = visit;
  const forms = await transaction
    .select()
    .from(siteEvents)
    .where(
      and(
        eq(siteEvents.siteId, siteId),
        eq(siteEvents.companyDomain, companyDomain),
        eq(siteEvents.kind, 'form'),
        gte(siteEvents.occurredAt, new Date(since.getTime() - clockSlackMs)),
      ),
    )
    .orderBy(asc(siteEvents.occurredAt), asc(siteEvents.id))
    .limit(mostForms);
  return forms
    .filter(({ path }) => matchesPath(path ?? '/', pathContains))
    .map((form) => ({
      ...{ workspaceId, signalId: signal.id, at, source: 'form' as const },
      dedupeKey: form.id,
      happenedAt: form.occurredAt,
      facts: { kind: 'form_sent' as const, path: form.path ?? '/' },
      company: { domain: companyDomain, name: form.companyName ?? '' },
      person: { name: form.personName, email: form.email },
    }));
}

function describeHits(transaction: Transaction, occasion: Occasion): Promise<NewHit[]> {
  const { settings } = occasion.signal;
  switch (settings.kind) {
    case 'page_viewed':
      return describePageHits(transaction, occasion, settings);
    case 'form_sent':
      return describeFormHits(transaction, occasion, settings);
    case 'technology_changed':
    case 'job_posted':
    case 'funding_raised':
    case 'meeting':
      return Promise.resolve([]);
  }
}

async function recordVisit(
  transaction: Transaction,
  { signals, visit, at }: { signals: readonly Signal[]; visit: FinishedVisit; at: Date },
) {
  const recorded: RecordedHit[] = [];
  for (const signal of signals.filter(({ siteId }) => siteId === visit.siteId)) {
    for (const hit of await describeHits(transaction, { signal, visit, at })) {
      recorded.push(await recordHit(transaction, hit));
    }
  }
  return recorded.filter((hit) => hit.status === 'recorded');
}

async function keepForLater(transaction: Transaction, visit: FinishedVisit, at: Date) {
  const { siteId, since, visitorIds } = visit;
  if (at.getTime() - since.getTime() > giveUpAfterMs) {
    return;
  }
  const before = sql.param(since, siteVisitors.pendingSince);
  await transaction
    .update(siteVisitors)
    .set({ pendingSince: sql`least(${siteVisitors.pendingSince}, ${before})` })
    .where(and(eq(siteVisitors.siteId, siteId), inArray(siteVisitors.visitorId, visitorIds)));
}

export function recordVisitHits(
  database: Database,
  { at, limit }: { at: Date; limit: number },
): Promise<VisitHits> {
  return database.transaction(async (transaction) => {
    const visits = await takeFinishedVisits(transaction, { at, limit });
    const found = visits.length === 0 ? [] : await listSignalsOf(transaction, visits);
    const signalIds = found.map(({ id }) => id);
    const signals = await lockSignalsInOrder(transaction, { signalIds, at });
    const total: VisitHits = { taken: visits.length, recorded: 0, started: 0, errors: [] };
    for (const visit of visits) {
      try {
        const hits = await transaction.transaction((savepoint) =>
          recordVisit(savepoint, { signals, visit, at }),
        );
        total.recorded += hits.length;
        total.started += hits.filter(({ eventId }) => eventId !== null).length;
      } catch (error) {
        total.errors.push(error);
        await keepForLater(transaction, visit, at);
      }
    }
    return total;
  });
}
