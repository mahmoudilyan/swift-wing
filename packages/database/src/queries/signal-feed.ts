import { signalSources, signalStates } from '@swift-wing/shared';
import type { SignalFacts, SignalFeed, SignalFilter, SignalHit } from '@swift-wing/shared';
import { and, count, desc, eq, gte, isNull, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { sheetRows, sheets, signalHits, signalViews, trackedSignals } from '../schema/index.ts';
import { escapeLike } from './automation-statistics.ts';
import { countUnnamedVisits } from './finished-visits.ts';
import { isOneOf } from './id-lists.ts';
import { hitState, listHitSteps, readOutcome } from './signal-outcomes.ts';
import type { HitStep } from './signal-outcomes.ts';
import { listSilentSites } from './silent-sites.ts';
import { monthStart } from './usage.ts';

type Viewer = { workspaceId: string; userId: string };
type FeedRequest = Viewer & {
  search: string;
  filters: readonly SignalFilter[];
  limit: number;
  offset: number;
  at: Date;
};

function matchSearch(search: string) {
  const text = `%${escapeLike(search)}%`;
  return search === ''
    ? undefined
    : or(
        sql`${signalHits.companyName} ilike ${text}`,
        sql`${signalHits.companyDomain} ilike ${text}`,
        and(
          isNull(signalHits.companyDomain),
          sql`concat_ws(' ', ${signalHits.personName}, ${signalHits.personEmail}) ilike ${text}`,
        ),
      );
}

function matchFilters(filters: readonly SignalFilter[]) {
  const sources = signalSources.filter((source) => filters.includes(source));
  const states = signalStates.filter((state) => filters.includes(state));
  return and(
    sources.length === 0
      ? undefined
      : sql`${signalHits.source}::text = any(${sql.param(sources)}::text[])`,
    states.length === 0 ? undefined : sql`${hitState} = any(${sql.param(states)}::text[])`,
  );
}

function selectHits(database: Pick<Database, 'select'>, { userId }: Pick<Viewer, 'userId'>) {
  return database
    .select({
      hit: signalHits,
      signal: { id: trackedSignals.id, name: trackedSignals.name, kind: trackedSignals.kind },
      state: hitState,
      isListed: sql`${sheetRows.id} is not null and ${sheets.id} is not null`.mapWith(Boolean),
      listName: sheets.name,
      isNew: sql`coalesce(${signalHits.createdAt} > ${signalViews.seenAt}, false)`.mapWith(Boolean),
    })
    .from(signalHits)
    .innerJoin(trackedSignals, eq(trackedSignals.id, signalHits.signalId))
    .leftJoin(sheets, and(eq(sheets.id, signalHits.sheetId), isNull(sheets.deletedAt)))
    .leftJoin(sheetRows, and(eq(sheetRows.id, signalHits.rowId), isNull(sheetRows.deletedAt)))
    .leftJoin(
      signalViews,
      and(eq(signalViews.workspaceId, signalHits.workspaceId), eq(signalViews.userId, userId)),
    );
}

export type FoundHit = Awaited<ReturnType<typeof listHits>>[number];

const newestFirst = [desc(signalHits.happenedAt), desc(signalHits.id)];

function listHits(database: Pick<Database, 'select'>, viewer: Viewer, hitIds: readonly string[]) {
  return selectHits(database, viewer)
    .where(and(eq(signalHits.workspaceId, viewer.workspaceId), isOneOf(signalHits.id, hitIds)))
    .orderBy(...newestFirst);
}

async function listPage(
  database: Pick<Database, 'select'>,
  viewer: Viewer,
  { where, limit, offset }: { where: SQL | undefined; limit: number; offset: number },
) {
  const page = await database
    .select({ id: signalHits.id })
    .from(signalHits)
    .where(and(eq(signalHits.workspaceId, viewer.workspaceId), where))
    .orderBy(...newestFirst)
    .limit(limit)
    .offset(offset);
  return listHits(
    database,
    viewer,
    page.map(({ id }) => id),
  );
}

export async function findHit(
  database: Pick<Database, 'select'>,
  { hitId, ...viewer }: Viewer & { hitId: string },
) {
  const [found] = await listHits(database, viewer, [hitId]);
  return found;
}

export function describeFoundHit(
  { hit, isListed, isNew, signal, state }: FoundHit,
  steps: readonly HitStep[],
): SignalHit {
  const { companyDomain, companyName, facts, happenedAt, id, personEmail, personName } = hit;
  const isLead = isListed && hit.sheetId !== null && hit.rowId !== null;
  return {
    ...{ id, signal, facts, isNew },
    happenedAt: happenedAt.toISOString(),
    company: companyDomain === null ? null : { name: companyName, domain: companyDomain },
    person:
      personName === null && personEmail === null ? null : { name: personName, email: personEmail },
    source: hit.source,
    outcome: readOutcome({ holdReason: hit.holdReason, state }, steps),
    lead: isLead ? { listId: hit.sheetId ?? '', leadId: hit.rowId ?? '' } : null,
  };
}

async function countChoices(
  database: Pick<Database, 'select'>,
  workspaceId: string,
  search: string,
): Promise<SignalFeed['counts']> {
  const found = database
    .select({ source: signalHits.source, state: hitState.as('state') })
    .from(signalHits)
    .innerJoin(trackedSignals, eq(trackedSignals.id, signalHits.signalId))
    .where(and(eq(signalHits.workspaceId, workspaceId), matchSearch(search)))
    .as('found');
  const rows = await database
    .select({ source: found.source, state: found.state, total: count() })
    .from(found)
    .groupBy(found.source, found.state);
  const sum = (filter: SignalFilter) =>
    rows
      .filter(({ source, state }) => source === filter || state === filter)
      .reduce((total, row) => total + row.total, 0);
  return {
    script: sum('script'),
    form: sum('form'),
    link: sum('link'),
    website_check: sum('website_check'),
    job_post: sum('job_post'),
    news: sum('news'),
    calendly: sum('calendly'),
    running: sum('running'),
    done: sum('done'),
    failed: sum('failed'),
    held: sum('held'),
    watching: sum('watching'),
    wrong: sum('wrong'),
  };
}

export async function readSignalFeed(
  database: Database,
  { search, filters, limit, offset, at, ...viewer }: FeedRequest,
): Promise<SignalFeed> {
  const { workspaceId } = viewer;
  const own = eq(signalHits.workspaceId, workspaceId);
  const since = monthStart(at);
  const where = and(matchSearch(search), matchFilters(filters));
  const [total, thisMonth, matching, counts, found, unnamedVisits, silentSites] = await Promise.all(
    [
      database.$count(signalHits, own),
      database.$count(signalHits, and(own, gte(signalHits.happenedAt, since))),
      database.$count(signalHits, and(own, where)),
      countChoices(database, workspaceId, search),
      listPage(database, viewer, { where, limit, offset }),
      countUnnamedVisits(database, { workspaceId, since }),
      listSilentSites(database, { workspaceId, at }),
    ],
  );
  const stepsOf = await listHitSteps(
    database,
    found.map(({ hit }) => hit),
  );
  const hits = found.map((item) => describeFoundHit(item, stepsOf(item.hit.eventId)));
  return { total, thisMonth, matching, counts, unnamedVisits, silentSites, hits };
}

export async function markSignalsSeen(
  database: Pick<Database, 'insert'>,
  { workspaceId, userId, at }: Viewer & { at: Date },
): Promise<void> {
  await database
    .insert(signalViews)
    .values({ workspaceId, userId, seenAt: at })
    .onConflictDoUpdate({
      target: [signalViews.workspaceId, signalViews.userId],
      set: { seenAt: sql`greatest(${signalViews.seenAt}, excluded.seen_at)` },
    });
}

export type LatestSignal = {
  rowId: string;
  hitId: string;
  happenedAt: string;
  facts: SignalFacts;
};

export async function listLatestSignals(
  database: Pick<Database, 'selectDistinctOn'>,
  {
    workspaceId,
    sheetId,
    rowIds,
  }: { workspaceId: string; sheetId: string; rowIds: readonly string[] },
): Promise<LatestSignal[]> {
  const found = await database
    .selectDistinctOn([signalHits.rowId], {
      rowId: signalHits.rowId,
      hitId: signalHits.id,
      happenedAt: signalHits.happenedAt,
      facts: signalHits.facts,
    })
    .from(signalHits)
    .where(
      and(
        eq(signalHits.workspaceId, workspaceId),
        eq(signalHits.sheetId, sheetId),
        isOneOf(signalHits.rowId, rowIds),
        isNull(signalHits.wrongAt),
      ),
    )
    .orderBy(signalHits.rowId, desc(signalHits.happenedAt), desc(signalHits.id));
  return found.flatMap(({ happenedAt, rowId, ...latest }) =>
    rowId === null ? [] : [{ ...latest, rowId, happenedAt: happenedAt.toISOString() }],
  );
}
