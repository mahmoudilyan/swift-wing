import { createHash } from 'node:crypto';
import { writeCompanyQuery } from '@swift-wing/shared';
import type { CompanyPreview, CompanyQuery, FoundCompany } from '@swift-wing/shared';
import { and, count, desc, eq, gt, lt, or, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { companyPreviews, companySearches } from '../schema/index.ts';

const mostPaidSearchesADay = 60;

export type SavedCompanySearch = {
  status: 'saved';
  searchId: string;
  queryHash: string;
  attempt: number;
};

function hashQuery(query: CompanyQuery) {
  return createHash('sha256').update(writeCompanyQuery(query)).digest('hex');
}

function lockText(transaction: Transaction, text: string) {
  return transaction.execute(sql`select pg_advisory_xact_lock(hashtextextended(${text}, 0))`);
}

async function findUsablePreview(transaction: Transaction, queryHash: string) {
  const isWithin = (interval: string) =>
    sql`${companyPreviews.startedAt} > now() - ${interval}::interval`;
  const [usable] = await transaction
    .select({ attempt: companyPreviews.attempt })
    .from(companyPreviews)
    .where(
      and(
        eq(companyPreviews.queryHash, queryHash),
        or(
          and(eq(companyPreviews.status, 'done'), isWithin('24 hours')),
          and(eq(companyPreviews.status, 'counting'), isWithin('90 seconds')),
        ),
      ),
    );
  return usable;
}

async function restartPreview(transaction: Transaction, queryHash: string, query: CompanyQuery) {
  const restarted = {
    query: {
      ...{ ...query, without: [], includeUnknownCountry: true },
      ...{ contact: 'any' as const, needsProducts: false },
    },
    status: 'counting' as const,
    startedAt: sql`now()`,
    finishedAt: null,
    matchCount: null,
    unknownCountryCount: null,
    isExact: null,
    sample: null,
  };
  const [started] = await transaction
    .insert(companyPreviews)
    .values({ queryHash, ...restarted })
    .onConflictDoUpdate({
      target: companyPreviews.queryHash,
      set: { ...restarted, attempt: sql`${companyPreviews.attempt} + 1` },
    })
    .returning({ attempt: companyPreviews.attempt });
  if (started === undefined) {
    throw new Error('The preview was not started');
  }
  return started.attempt;
}

const isRecent = gt(companySearches.createdAt, sql`now() - interval '24 hours'`);

async function countPaidSearches(transaction: Transaction, workspaceId: string) {
  const [recent] = await transaction
    .select({ total: count() })
    .from(companySearches)
    .where(and(eq(companySearches.workspaceId, workspaceId), companySearches.isPaid, isRecent));
  return recent?.total ?? 0;
}

async function insertSearch(
  transaction: Transaction,
  search: Pick<typeof companySearches.$inferInsert, 'isPaid' | 'queryHash' | 'workspaceId'>,
) {
  const [created] = await transaction
    .insert(companySearches)
    .values(search)
    .returning({ id: companySearches.id });
  if (created === undefined) {
    throw new Error('The search was not saved');
  }
  return created.id;
}

async function openSearch(
  transaction: Transaction,
  { workspaceId, queryHash }: { workspaceId: string; queryHash: string },
) {
  const [own] = await transaction
    .select({ id: companySearches.id })
    .from(companySearches)
    .where(
      and(
        eq(companySearches.workspaceId, workspaceId),
        eq(companySearches.queryHash, queryHash),
        isRecent,
      ),
    )
    .orderBy(desc(companySearches.createdAt))
    .limit(1);
  return own?.id ?? insertSearch(transaction, { workspaceId, queryHash, isPaid: false });
}

export function saveCompanySearch(
  database: Database,
  { workspaceId, query }: { workspaceId: string; query: CompanyQuery },
): Promise<SavedCompanySearch | { status: 'too_many' }> {
  const queryHash = hashQuery(query);
  return database.transaction(async (transaction) => {
    await lockText(transaction, `company-searches ${workspaceId}`);
    await lockText(transaction, `company-preview ${queryHash}`);
    const usable = await findUsablePreview(transaction, queryHash);
    if (usable !== undefined) {
      const searchId = await openSearch(transaction, { workspaceId, queryHash });
      return { status: 'saved', searchId, queryHash, attempt: usable.attempt };
    }
    if ((await countPaidSearches(transaction, workspaceId)) >= mostPaidSearchesADay) {
      return { status: 'too_many' };
    }
    const attempt = await restartPreview(transaction, queryHash, query);
    const searchId = await insertSearch(transaction, { workspaceId, queryHash, isPaid: true });
    return { status: 'saved', searchId, queryHash, attempt };
  });
}

type PreviewReference = { queryHash: string; attempt: number };

function isOpen({ queryHash, attempt }: PreviewReference) {
  return and(
    eq(companyPreviews.queryHash, queryHash),
    eq(companyPreviews.attempt, attempt),
    eq(companyPreviews.status, 'counting'),
  );
}

export async function findOpenPreview(database: Database, reference: PreviewReference) {
  const [open] = await database
    .select({
      query: companyPreviews.query,
      startedAt: companyPreviews.startedAt,
      searchId: companySearches.id,
      workspaceId: companySearches.workspaceId,
    })
    .from(companyPreviews)
    .innerJoin(
      companySearches,
      and(eq(companySearches.queryHash, companyPreviews.queryHash), companySearches.isPaid),
    )
    .where(isOpen(reference))
    .orderBy(desc(companySearches.createdAt))
    .limit(1);
  return open;
}

export type CompanyCount = {
  matchCount: number;
  unknownCountryCount: number;
  isExact: boolean;
  companies: FoundCompany[];
};

export function saveCompanyCount(
  database: Database,
  {
    searchId,
    costMicros,
    companies: sample,
    queryHash,
    attempt,
    ...counts
  }: PreviewReference & CompanyCount & { searchId: string; costMicros: number },
): Promise<boolean> {
  return database.transaction(async (transaction) => {
    const { rowCount } = await transaction
      .update(companyPreviews)
      .set({ ...counts, sample, status: 'done', finishedAt: sql`clock_timestamp()` })
      .where(isOpen({ queryHash, attempt }));
    if (rowCount !== 1) {
      return false;
    }
    await transaction
      .update(companySearches)
      .set({ costMicros: sql`${companySearches.costMicros} + ${costMicros}` })
      .where(eq(companySearches.id, searchId));
    return true;
  });
}

export async function failCompanyPreview(database: Database, reference: PreviewReference) {
  await database
    .update(companyPreviews)
    .set({ status: 'failed', finishedAt: sql`clock_timestamp()` })
    .where(isOpen(reference));
}

export async function readCompanyPreview(
  database: Database,
  { workspaceId, searchId }: { workspaceId: string; searchId: string },
): Promise<CompanyPreview | undefined> {
  const [found] = await database
    .select({
      queryHash: companyPreviews.queryHash,
      attempt: companyPreviews.attempt,
      status: companyPreviews.status,
      matchCount: companyPreviews.matchCount,
      unknownCountryCount: companyPreviews.unknownCountryCount,
      isExact: companyPreviews.isExact,
      sample: companyPreviews.sample,
      isLate: lt(companyPreviews.startedAt, sql`now() - interval '90 seconds'`).mapWith(Boolean),
    })
    .from(companySearches)
    .innerJoin(companyPreviews, eq(companyPreviews.queryHash, companySearches.queryHash))
    .where(and(eq(companySearches.id, searchId), eq(companySearches.workspaceId, workspaceId)));
  if (found === undefined) {
    return undefined;
  }
  if (found.status === 'counting' && found.isLate) {
    await failCompanyPreview(database, found);
    return { status: 'failed', id: searchId };
  }
  return found.status === 'done'
    ? {
        status: 'done',
        id: searchId,
        matchCount: found.matchCount ?? 0,
        unknownCountryCount: found.unknownCountryCount ?? 0,
        isExact: found.isExact ?? false,
        companies: found.sample ?? [],
      }
    : { status: found.status, id: searchId };
}

export async function purgeCompanySearches(
  database: Database,
  { before }: { before: Date },
): Promise<number> {
  await database.delete(companySearches).where(lt(companySearches.createdAt, before));
  const { rowCount } = await database
    .delete(companyPreviews)
    .where(lt(companyPreviews.startedAt, before));
  return rowCount ?? 0;
}

export async function sumSearchCosts(
  database: Database,
  { from, to }: { from: Date; to: Date },
): Promise<{ workspaceId: string; micros: number }[]> {
  const { rows } = await database.execute<{ workspace_id: string; micros: string }>(sql`
    select workspace_id, sum(cost_micros)::text as micros from (
      select workspace_id, cost_micros, created_at from company_searches
      union all
      select sheets.workspace_id, list_builds.cost_micros, list_builds.created_at
      from list_builds join sheets on sheets.id = list_builds.sheet_id
      union all
      select workspace_id, cost_micros, asked_at from tool_company_counts
    ) as costs
    where workspace_id is not null and cost_micros > 0 and created_at >= ${from.toISOString()}::timestamptz
      and created_at < ${to.toISOString()}::timestamptz
    group by workspace_id`);
  return rows.map(({ workspace_id: workspaceId, micros }) => ({
    workspaceId,
    micros: Number(micros),
  }));
}
