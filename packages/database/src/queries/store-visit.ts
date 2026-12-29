import type { CollectedEvent } from '@swift-wing/shared';
import {
  cleanPagePath,
  findCompanyOfEmail,
  hidePersonalParts,
  maximumEventsPerMonth,
  readPageKey,
} from '@swift-wing/shared';
import { and, desc, eq, gte, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { collectCounters, siteEvents, sites, siteVisitors } from '../schema/index.ts';
import { recordNotice } from './notices.ts';

const secondMs = 1000;
const minuteMs = 60 * secondMs;
const dayMs = 24 * 60 * minuteMs;
const sameEventMs = 30 * secondMs;
const visitPauseMs = 30 * minuteMs;
const clockSlackMs = 10 * minuteMs;
const siteSeenEveryMs = 30 * secondMs;
const daysBeforeName = 30;
const mostRecentEvents = 200;

type SitePlace = { workspaceId: string; siteId: string };
type VisitorPlace = SitePlace & { visitorId: string };
export type NewVisit = VisitorPlace & { events: readonly CollectedEvent[]; at: Date };
export type StoredVisit = 'stored' | 'nothing_new' | 'full';

type StoredEvent = typeof siteEvents.$inferInsert;
type Person = {
  email: string | null;
  personName: string | null;
  companyName: string | null;
  companyDomain: string | null;
};
type Recent = { kind: string; pageKey: string | null; email: string | null; occurredAt: Date };
type LeaveEvent = Extract<CollectedEvent, { kind: 'leave' }>;
type NamingEvent = Extract<CollectedEvent, { kind: 'form' | 'identify' }>;

class NothingToStoreError extends Error {
  readonly reason: Exclude<StoredVisit, 'stored'>;

  constructor(reason: Exclude<StoredVisit, 'stored'>) {
    super('Nothing is stored');
    this.reason = reason;
  }
}

export function startOfMonth(at: Date) {
  return new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1));
}

function readClientTime(text: string, at: Date) {
  const time = new Date(text);
  const distance = at.getTime() - time.getTime();
  return distance < 0 || distance > clockSlackMs ? at : time;
}

function isRepeated(event: Recent, recent: readonly Recent[]) {
  return recent.some(
    ({ kind, pageKey, email, occurredAt }) =>
      kind === event.kind &&
      pageKey === event.pageKey &&
      email === event.email &&
      Math.abs(occurredAt.getTime() - event.occurredAt.getTime()) < sameEventMs,
  );
}

function startsVisit(occurredAt: Date, recent: readonly Recent[]) {
  return !recent.some(
    (page) =>
      page.kind === 'page' && occurredAt.getTime() - page.occurredAt.getTime() < visitPauseMs,
  );
}

function cleanText(text: string) {
  return text.replaceAll(/[\s\p{Cc}\p{Bidi_Control}]+/gu, ' ').trim();
}

function readText(text: string | undefined) {
  const trimmed = cleanText(text ?? '');
  return trimmed === '' ? null : trimmed;
}

function namePerson(before: Person, event: NamingEvent): Person {
  const companyDomain = findCompanyOfEmail(event.email);
  if (companyDomain === null && before.companyDomain !== null) {
    return before;
  }
  const isSame = event.email === before.email;
  const given: { name?: string | undefined; company?: string | undefined } =
    event.kind === 'form' ? event : {};
  return {
    email: event.email,
    personName: readText(given.name) ?? (isSame ? before.personName : null),
    companyName: readText(given.company) ?? (isSame ? before.companyName : null),
    companyDomain,
  };
}

type Reading = { place: VisitorPlace; at: Date; person: Person; recent: Recent[] };
type PageEvent = Extract<CollectedEvent, { kind: 'page' }>;

function readPage({ at, person, place, recent }: Reading, event: PageEvent) {
  const { id, kind, referrer, title } = event;
  const path = hidePersonalParts(event.path);
  const page = {
    ...{ kind, pageKey: readPageKey(path), email: null },
    occurredAt: readClientTime(event.at, at),
  };
  if (isRepeated(page, recent)) {
    return undefined;
  }
  return {
    ...{
      ...place,
      ...page,
      id,
      title: cleanText(title),
      path: cleanPagePath(path),
      receivedAt: at,
    },
    referrer: cleanReferrer(referrer),
    startsVisit: startsVisit(page.occurredAt, recent),
    companyDomain: person.companyDomain,
  };
}

function cleanReferrer(referrer: string) {
  const url = URL.parse(referrer);
  return url !== null && ['http:', 'https:'].includes(url.protocol) ? url.origin : '';
}

function readNaming({ at, person, place, recent }: Reading, event: NamingEvent) {
  const { email, id, kind } = event;
  const isForm = kind === 'form';
  const path = isForm ? hidePersonalParts(event.path) : null;
  const naming = {
    ...{ kind, email, occurredAt: at },
    pageKey: path === null ? null : readPageKey(path),
  };
  if (isForm ? isRepeated(naming, recent) : namePerson(person, event).email === person.email) {
    return undefined;
  }
  return {
    ...{ ...place, ...naming, id, receivedAt: at },
    path: path === null ? null : cleanPagePath(path),
    personName: isForm ? readText(event.name) : null,
    companyName: isForm ? readText(event.company) : null,
    companyDomain: findCompanyOfEmail(email) ?? person.companyDomain,
  };
}

function readEvents(
  { events, at, ...place }: NewVisit,
  { person, recent }: { person: Person; recent: readonly Recent[] },
) {
  const stored: (StoredEvent & Recent)[] = [];
  let visitor = person;
  for (const event of events) {
    if (event.kind === 'leave') {
      continue;
    }
    const reading = { place, at, person: visitor, recent: [...recent, ...stored] };
    const read = event.kind === 'page' ? readPage(reading, event) : readNaming(reading, event);
    if (read !== undefined) {
      visitor = event.kind === 'page' ? visitor : namePerson(visitor, event);
      stored.push(read);
    }
  }
  return { stored, visitor };
}

const personColumns = {
  email: siteVisitors.email,
  personName: siteVisitors.personName,
  companyName: siteVisitors.companyName,
  companyDomain: siteVisitors.companyDomain,
};

function isVisitor({ siteId, visitorId }: VisitorPlace) {
  return and(eq(siteVisitors.siteId, siteId), eq(siteVisitors.visitorId, visitorId));
}

function isOfVisitor({ siteId, visitorId }: VisitorPlace) {
  return and(eq(siteEvents.siteId, siteId), eq(siteEvents.visitorId, visitorId));
}

async function lockVisitor(transaction: Transaction, { at, ...visit }: NewVisit) {
  const { siteId, visitorId, workspaceId } = visit;
  await transaction
    .insert(siteVisitors)
    .values({ siteId, visitorId, workspaceId, firstSeenAt: at, lastSeenAt: at })
    .onConflictDoNothing();
  const [person] = await transaction
    .select(personColumns)
    .from(siteVisitors)
    .where(isVisitor({ siteId, visitorId, workspaceId }))
    .for('no key update');
  if (person === undefined) {
    throw new NothingToStoreError('nothing_new');
  }
  return person;
}

async function dropKnownEvents(transaction: Transaction, visit: NewVisit): Promise<NewVisit> {
  const ids = visit.events.filter(({ kind }) => kind !== 'leave').map(({ id }) => id);
  if (ids.length === 0) {
    return visit;
  }
  const known = await transaction
    .select({ id: siteEvents.id })
    .from(siteEvents)
    .where(and(eq(siteEvents.siteId, visit.siteId), inArray(siteEvents.id, ids)));
  const seen = new Set(known.map(({ id }) => id));
  const events = visit.events.filter(({ id, kind }) => {
    const isNew = kind === 'leave' || !seen.has(id);
    if (kind !== 'leave') {
      seen.add(id);
    }
    return isNew;
  });
  return { ...visit, events };
}

function listRecent(transaction: Transaction, visit: NewVisit): Promise<Recent[]> {
  return transaction
    .select({
      kind: siteEvents.kind,
      pageKey: siteEvents.pageKey,
      email: siteEvents.email,
      occurredAt: siteEvents.occurredAt,
    })
    .from(siteEvents)
    .where(
      and(
        isOfVisitor(visit),
        gte(siteEvents.occurredAt, new Date(visit.at.getTime() - visitPauseMs - clockSlackMs)),
      ),
    )
    .orderBy(desc(siteEvents.occurredAt))
    .limit(mostRecentEvents);
}

async function saveSeconds(transaction: Transaction, visit: NewVisit) {
  let count = 0;
  const leaves = visit.events.filter((event): event is LeaveEvent => event.kind === 'leave');
  for (const { id, seconds } of leaves) {
    const { rowCount } = await transaction
      .update(siteEvents)
      .set({ seconds })
      .where(
        and(
          isOfVisitor(visit),
          eq(siteEvents.id, id),
          eq(siteEvents.kind, 'page'),
          lt(sql`coalesce(${siteEvents.seconds}, 0)`, seconds),
        ),
      );
    count += rowCount ?? 0;
  }
  return count;
}

async function countStored(
  transaction: Transaction,
  { siteId, count, at }: { siteId: string; count: number; at: Date },
) {
  const place = { siteId, kind: 'month' as const, windowStart: startOfMonth(at) };
  const added = await transaction
    .insert(collectCounters)
    .values({ ...place, count })
    .onConflictDoUpdate({
      target: [
        collectCounters.siteId,
        collectCounters.kind,
        collectCounters.subject,
        collectCounters.windowStart,
      ],
      set: { count: sql`${collectCounters.count} + ${count}` },
      setWhere: sql`${collectCounters.count} + ${count} <= ${maximumEventsPerMonth}`,
    })
    .returning({ count: collectCounters.count });
  if (added.length === 0) {
    throw new NothingToStoreError('full');
  }
}

async function nameEarlierVisits(
  transaction: Transaction,
  visit: NewVisit,
  { companyDomain }: Person,
) {
  await transaction
    .update(siteEvents)
    .set({ companyDomain })
    .where(
      and(
        isOfVisitor(visit),
        isNull(siteEvents.companyDomain),
        gte(siteEvents.occurredAt, new Date(visit.at.getTime() - daysBeforeName * dayMs)),
      ),
    );
}

async function saveVisitor(
  transaction: Transaction,
  visit: NewVisit,
  { before, stored, visitor }: { before: Person; stored: StoredEvent[]; visitor: Person },
) {
  const { at } = visit;
  const naming = stored.findLast(({ kind }) => kind !== 'page');
  const isNamed = stored.some(({ companyDomain }) => companyDomain != null);
  await transaction
    .update(siteVisitors)
    .set({
      lastSeenAt: at,
      ...(naming !== undefined && visitor !== before
        ? {
            ...visitor,
            identifiedAt: at,
            identifiedBy: naming.kind === 'form' ? ('form' as const) : ('script' as const),
          }
        : {}),
      ...(isNamed
        ? {
            pendingSince: sql`coalesce(${siteVisitors.pendingSince}, ${sql.param(at, siteVisitors.pendingSince)})`,
          }
        : {}),
    })
    .where(isVisitor(visit));
}

async function markSiteSeen(transaction: Transaction, { at, siteId, workspaceId }: NewVisit) {
  const [seen] = await transaction
    .update(sites)
    .set({
      firstVisitAt: sql`coalesce(${sites.firstVisitAt}, ${sql.param(at, sites.firstVisitAt)})`,
      lastVisitAt: at,
    })
    .where(
      and(
        eq(sites.id, siteId),
        or(
          isNull(sites.lastVisitAt),
          lt(sites.lastVisitAt, new Date(at.getTime() - siteSeenEveryMs)),
        ),
      ),
    )
    .returning({ domain: sites.domain, firstVisitAt: sites.firstVisitAt });
  if (seen?.firstVisitAt?.getTime() === at.getTime()) {
    await recordNotice(transaction, {
      ...{ workspaceId, kind: 'first_visit', key: `first-visit:${siteId}` },
      subject: `The first visit to ${seen.domain} came in`,
      text: `The code on ${seen.domain} works. Swiftwing counts its visits from now on.`,
      path: `/settings/website-script?site=${siteId}`,
    });
  }
}

async function store(transaction: Transaction, request: NewVisit) {
  const before = await lockVisitor(transaction, request);
  const visit = await dropKnownEvents(transaction, request);
  const recent = await listRecent(transaction, visit);
  const { stored, visitor } = readEvents(visit, { person: before, recent });
  if (stored.length > 0) {
    await transaction.insert(siteEvents).values(stored).onConflictDoNothing();
  }
  const updated = await saveSeconds(transaction, visit);
  if (stored.length + updated === 0) {
    throw new NothingToStoreError('nothing_new');
  }
  if (before.companyDomain === null && visitor.companyDomain !== null) {
    await nameEarlierVisits(transaction, visit, visitor);
  }
  await saveVisitor(transaction, visit, { before, stored, visitor });
  if (stored.length > 0) {
    await countStored(transaction, { siteId: visit.siteId, count: stored.length, at: visit.at });
  }
  if (stored.some(({ kind }) => kind === 'page')) {
    await markSiteSeen(transaction, visit);
  }
}

export async function storeVisit(database: Database, visit: NewVisit): Promise<StoredVisit> {
  try {
    await database.transaction((transaction) => store(transaction, visit));
    return 'stored';
  } catch (error) {
    if (error instanceof NothingToStoreError) {
      return error.reason;
    }
    throw error;
  }
}
