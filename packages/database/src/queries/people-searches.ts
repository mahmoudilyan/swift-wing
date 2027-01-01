import { createHash } from 'node:crypto';
import type { FoundPerson, RuleGroup, SearchAdvice, SearchPreview } from '@swift-wing/shared';
import { and, count, desc, eq, gt, lt, or, sql } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { peopleSearches } from '../schema/index.ts';
import { leaveOutPeople } from './known-people.ts';
import type { LeaveOut } from './known-people.ts';

const shownPeople = 14;
const mostNewSearches = 30;

type RuleItem = RuleGroup['rules'][number];

function normaliseItem(item: RuleItem): unknown {
  if (item.kind === 'group') {
    return { ...item, rules: item.rules.map(normaliseItem) };
  }
  const { id, field, operator, values, from = null, to = null } = item;
  const texts = [...new Set(values.map((value) => value.toLowerCase()))].toSorted();
  return { id, field, operator, values: texts, from, to };
}

function hashRules({ match, rules }: RuleGroup) {
  return createHash('sha256')
    .update(JSON.stringify([match, rules.map(normaliseItem)]))
    .digest('hex');
}

function isWithin(interval: string) {
  return gt(peopleSearches.createdAt, sql`now() - ${interval}::interval`);
}

export type SavedSearch = { status: 'saved'; searchId: string; isNew: boolean };

export function savePeopleSearch(
  database: Database,
  { workspaceId, rules }: { workspaceId: string; rules: RuleGroup },
): Promise<SavedSearch | { status: 'too_many' }> {
  const queryHash = hashRules(rules);
  return database.transaction(async (transaction) => {
    await transaction.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`people-searches ${workspaceId}`}, 0))`,
    );
    const [usable] = await transaction
      .select({ id: peopleSearches.id })
      .from(peopleSearches)
      .where(
        and(
          eq(peopleSearches.workspaceId, workspaceId),
          eq(peopleSearches.queryHash, queryHash),
          or(
            and(eq(peopleSearches.status, 'done'), isWithin('1 hour')),
            and(eq(peopleSearches.status, 'counting'), isWithin('90 seconds')),
          ),
        ),
      )
      .orderBy(desc(peopleSearches.createdAt))
      .limit(1);
    if (usable !== undefined) {
      return { status: 'saved', searchId: usable.id, isNew: false };
    }
    const [recent] = await transaction
      .select({ total: count() })
      .from(peopleSearches)
      .where(and(eq(peopleSearches.workspaceId, workspaceId), isWithin('1 minute')));
    if ((recent?.total ?? 0) >= mostNewSearches) {
      return { status: 'too_many' };
    }
    const [created] = await transaction
      .insert(peopleSearches)
      .values({ workspaceId, queryHash, rules })
      .returning({ id: peopleSearches.id });
    if (created === undefined) {
      throw new Error('The search was not saved');
    }
    return { status: 'saved', searchId: created.id, isNew: true };
  });
}

export async function findPeopleSearch(database: Database, searchId: string) {
  const [search] = await database
    .select({
      workspaceId: peopleSearches.workspaceId,
      rules: peopleSearches.rules,
      status: peopleSearches.status,
      matchCount: peopleSearches.matchCount,
    })
    .from(peopleSearches)
    .where(eq(peopleSearches.id, searchId));
  return search;
}

function closeSearch(
  database: Database,
  searchId: string,
  values: Partial<typeof peopleSearches.$inferInsert>,
) {
  return database
    .update(peopleSearches)
    .set({ ...values, finishedAt: sql`clock_timestamp()` })
    .where(and(eq(peopleSearches.id, searchId), eq(peopleSearches.status, 'counting')));
}

export type PeopleCount = {
  matchCount: number;
  isExact: boolean;
  people: FoundPerson[];
  companyCount?: number | null;
};

export async function savePeopleCount(
  database: Database,
  {
    searchId,
    matchCount,
    isExact,
    people,
    companyCount = null,
  }: PeopleCount & { searchId: string },
) {
  const found = { matchCount, isExact, companyCount, sample: people };
  if (matchCount > 0) {
    await closeSearch(database, searchId, { ...found, status: 'done' });
    return;
  }
  await database
    .update(peopleSearches)
    .set(found)
    .where(and(eq(peopleSearches.id, searchId), eq(peopleSearches.status, 'counting')));
}

export async function finishPeopleSearch(
  database: Database,
  { searchId, advice }: { searchId: string; advice: SearchAdvice | null },
) {
  await closeSearch(database, searchId, { status: 'done', advice });
}

export async function failPeopleSearch(database: Database, searchId: string) {
  await closeSearch(database, searchId, { status: 'failed' });
}

type PreviewRequest = LeaveOut & { workspaceId: string; searchId: string };

async function readSearch(database: Database, { workspaceId, searchId }: PreviewRequest) {
  const own = and(eq(peopleSearches.id, searchId), eq(peopleSearches.workspaceId, workspaceId));
  const [search] = await database
    .select({
      status: peopleSearches.status,
      matchCount: peopleSearches.matchCount,
      isExact: peopleSearches.isExact,
      companyCount: peopleSearches.companyCount,
      sample: peopleSearches.sample,
      advice: peopleSearches.advice,
      isLate: lt(peopleSearches.createdAt, sql`now() - interval '90 seconds'`).mapWith(Boolean),
    })
    .from(peopleSearches)
    .where(own);
  if (search?.status === 'counting' && search.isLate) {
    await failPeopleSearch(database, searchId);
    return { ...search, status: 'failed' as const };
  }
  return search;
}

export async function readPeopleSearch(
  database: Database,
  request: PreviewRequest,
): Promise<SearchPreview | undefined> {
  const search = await readSearch(database, request);
  if (search === undefined) {
    return undefined;
  }
  const { status, matchCount, companyCount, isExact, sample, advice } = search;
  const id = request.searchId;
  if (status !== 'done') {
    return { status, id };
  }
  const people = await leaveOutPeople(database, { ...request, people: sample ?? [] });
  return {
    status,
    id,
    matchCount: matchCount ?? 0,
    companyCount,
    isExact: isExact ?? false,
    people: people
      .slice(0, shownPeople)
      .map(({ name, jobTitle, company }) => ({ name, jobTitle, company })),
    advice,
  };
}

export async function purgePeopleSearches(
  database: Database,
  { before }: { before: Date },
): Promise<number> {
  const { rowCount } = await database
    .delete(peopleSearches)
    .where(lt(peopleSearches.createdAt, before));
  return rowCount ?? 0;
}
