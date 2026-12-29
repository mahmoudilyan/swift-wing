import { countOnce, dayMs, matchesPath } from '@swift-wing/shared';
import type { SignalHitDetail, SignalStep } from '@swift-wing/shared';
import { and, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { lookups, sheetRows, siteEvents, trackedSignals } from '../schema/index.ts';
import { isOneOf } from './id-lists.ts';
import { listColumns, readFieldKeys } from './list-columns.ts';
import { readLeadValues } from './read-lead-values.ts';
import { describeFoundHit, findHit } from './signal-feed.ts';
import type { FoundHit } from './signal-feed.ts';
import { isMoving, listHitSteps } from './signal-outcomes.ts';
import type { HitStep } from './signal-outcomes.ts';

type Reader = Pick<Database, 'select'>;
type Visit = SignalHitDetail['visits'][number];
type VisitedPlace = FoundHit['hit'] & { siteId: string; companyDomain: string };

const mostVisits = 50;
const beforeFormMs = 30 * 60_000;

const nobody = { industry: null, country: null, size: null };

async function readAbout(database: Reader, { hit, isListed }: FoundHit) {
  const { rowId, sheetId } = hit;
  if (!isListed || rowId === null || sheetId === null) {
    return nobody;
  }
  const [columns, [row]] = await Promise.all([
    listColumns(database, sheetId),
    database.select({ values: sheetRows.values }).from(sheetRows).where(eq(sheetRows.id, rowId)),
  ]);
  const {
    company_size: size,
    country,
    industry,
  } = readLeadValues(row?.values ?? {}, readFieldKeys(columns));
  return { industry, country, size };
}

function listEvents(
  database: Reader,
  { siteId, companyDomain }: { siteId: string; companyDomain: string },
  { since, until }: { since: Date; until: Date },
) {
  return database
    .select()
    .from(siteEvents)
    .where(
      and(
        eq(siteEvents.siteId, siteId),
        eq(siteEvents.companyDomain, companyDomain),
        inArray(siteEvents.kind, ['page', 'form']),
        gte(siteEvents.occurredAt, since),
        lte(siteEvents.occurredAt, until),
      ),
    )
    .orderBy(desc(siteEvents.occurredAt), desc(siteEvents.id))
    .limit(mostVisits);
}

type EventRow = Awaited<ReturnType<typeof listEvents>>[number];

function describeVisits(events: readonly EventRow[], isCounted: (event: EventRow) => boolean) {
  const visits = events.map((event): Visit => ({
    at: event.occurredAt.toISOString(),
    path: event.path ?? '/',
    title: event.title ?? '',
    seconds: event.seconds,
    isCounted: isCounted(event),
  }));
  return { visits, cameFrom: readHost(events.find(({ referrer }) => referrer)?.referrer) };
}

function readHost(referrer: string | null | undefined) {
  const url = URL.parse(referrer ?? '');
  return url === null || url.hostname === '' ? null : url.hostname.replace(/^www\./, '');
}

async function readPageVisits(
  database: Reader,
  { countedUntil, createdAt, ...place }: VisitedPlace,
) {
  const { facts } = place;
  if (facts.kind !== 'page_viewed' || countedUntil === null) {
    return { visits: [], cameFrom: null };
  }
  const since = new Date(countedUntil.getTime() - facts.withinDays * dayMs);
  const events = await listEvents(database, place, { since, until: createdAt });
  const [signal] = await database
    .select({ settings: trackedSignals.settings })
    .from(trackedSignals)
    .where(eq(trackedSignals.id, place.signalId));
  const pathContains = signal?.settings.kind === 'page_viewed' ? signal.settings.pathContains : '';
  const pages = events.toReversed().filter(({ kind }) => kind === 'page');
  const matching = pages.map((event) => ({
    ...event,
    path: event.path ?? '/',
    title: event.title ?? '',
    at: event.occurredAt,
  }));
  const counted = new Set(
    countOnce(matching.filter(({ path }) => matchesPath(path, pathContains))).map(({ id }) => id),
  );
  return describeVisits(pages, ({ id }) => counted.has(id));
}

async function readFormVisit(database: Reader, { dedupeKey, happenedAt, ...place }: VisitedPlace) {
  const since = new Date(happenedAt.getTime() - beforeFormMs);
  const events = await listEvents(database, place, { since, until: happenedAt });
  const form = events.find(({ id }) => id === dedupeKey);
  const ofVisitor = events.filter(
    ({ id, kind, visitorId }) =>
      visitorId === form?.visitorId && (kind === 'page' || id === dedupeKey),
  );
  return describeVisits(ofVisitor.toReversed(), ({ id }) => id === dedupeKey);
}

async function readVisits(database: Reader, { hit }: FoundHit) {
  const [signal] = await database
    .select({ siteId: trackedSignals.siteId })
    .from(trackedSignals)
    .where(eq(trackedSignals.id, hit.signalId));
  const siteId = signal?.siteId ?? null;
  const { companyDomain, facts } = hit;
  if (siteId === null || companyDomain === null) {
    return { visits: [], cameFrom: null };
  }
  const place = { ...hit, siteId, companyDomain };
  return facts.kind === 'form_sent'
    ? readFormVisit(database, place)
    : readPageVisits(database, place);
}

const states = { open: 'running', passed: 'done', failed: 'failed' } as const;

function describeStep({ action, code, detail, result, status, workflow }: HitStep): SignalStep[] {
  if (action === null || status === null || (status === 'passed' && result === null)) {
    return status === 'failed' ? [{ workflow, action, state: 'failed', result, code, detail }] : [];
  }
  return [{ workflow, action, state: states[status], result, code, detail }];
}

function describeWorkflowSteps(steps: readonly HitStep[]): SignalStep[] {
  const [first] = steps;
  const shown = steps.flatMap(describeStep);
  if (first === undefined) {
    return shown;
  }
  const whole = { workflow: first.workflow, action: null, result: null, code: null, detail: null };
  if (isMoving(first) && shown.every(({ state }) => state !== 'running')) {
    return [...shown, { ...whole, state: 'running' }];
  }
  return shown.length === 0 && first.progress === 'finished'
    ? [{ ...whole, state: 'done' }]
    : shown;
}

async function sumLookups(database: Reader, steps: readonly HitStep[]) {
  const runIds = steps.flatMap(({ runId }) => runId ?? []);
  const [rowId] = steps.map((step) => step.rowId);
  if (runIds.length === 0 || rowId === undefined) {
    return 0;
  }
  const [spent] = await database
    .select({ micros: sql`coalesce(sum(${lookups.costMicros}), 0)`.mapWith(Number) })
    .from(lookups)
    .where(and(isOneOf(lookups.runId, runIds), eq(lookups.ownerRowId, rowId)));
  return spent?.micros ?? 0;
}

export async function findSignalHit(
  database: Database,
  reference: { workspaceId: string; userId: string; hitId: string },
): Promise<SignalHitDetail | undefined> {
  const found = await findHit(database, reference);
  if (found === undefined) {
    return undefined;
  }
  const steps = (await listHitSteps(database, [found.hit]))(found.hit.eventId);
  const [about, visited, creditMicros] = await Promise.all([
    readAbout(database, found),
    readVisits(database, found),
    sumLookups(database, steps),
  ]);
  const isShown = found.state !== 'held' && found.state !== 'watching';
  return {
    ...visited,
    ...{ about, creditMicros: creditMicros + found.hit.creditMicros },
    hit: describeFoundHit(found, steps),
    steps: isShown
      ? [...Map.groupBy(steps, ({ enrollmentId }) => enrollmentId).values()].flatMap(
          describeWorkflowSteps,
        )
      : [],
    listName: found.isListed ? found.listName : null,
  };
}
