import {
  createLeadKeyIndex,
  maximumListLeads,
  peopleSearchOrigin,
  readLeadField,
} from '@swift-wing/shared';
import type { FoundPerson, LeadField } from '@swift-wing/shared';
import { asc, eq, sql } from 'drizzle-orm';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import type { Database, Transaction } from '../create-database.ts';
import { listBuilds, sheets, workspaces } from '../schema/index.ts';
import { closeBuild } from './build-status.ts';
import { settleSearchCredits } from './credits.ts';
import { recordEvents } from './events.ts';
import { markFoundContacts } from './found-contacts.ts';
import { leaveOutPeople, readPersonKeys } from './known-people.ts';
import { indexRows, lockWorkspaceLeads } from './leads.ts';
import { listColumns } from './list-columns.ts';
import { appendRows, listRowKeys } from './append-rows.ts';
import { refreshSheetStats } from './list-stats.ts';
import { lockUsage } from './usage.ts';

const mostPages = 1000;

export type BuildStatus = (typeof listBuilds.$inferSelect)['status'];

const isListDeleted =
  sql`(${sheets.deletedAt} is not null or ${workspaces.deletedAt} is not null)`.mapWith(Boolean);

function selectBuild(database: Pick<Database, 'select'>, buildId: string) {
  return database
    .select({
      id: listBuilds.id,
      sheetId: listBuilds.sheetId,
      workspaceId: sheets.workspaceId,
      isListDeleted,
      kind: listBuilds.kind,
      rules: listBuilds.rules,
      query: listBuilds.query,
      sources: listBuilds.sources,
      leaveOutKnown: listBuilds.leaveOutKnown,
      leaveOutDoNotContact: listBuilds.leaveOutDoNotContact,
      requestedCount: listBuilds.requestedCount,
      addedCount: listBuilds.addedCount,
      priceMicros: listBuilds.priceMicros,
      companyLimit: listBuilds.companyLimit,
      companyPriceMicros: listBuilds.companyPriceMicros,
      companyCount: listBuilds.companyCount,
      companyPages: listBuilds.companyPages,
      hasAllCompanies: listBuilds.hasAllCompanies,
      usageMonth: listBuilds.usageMonth,
      reservedMicros: listBuilds.reservedMicros,
      status: listBuilds.status,
      branch: listBuilds.branch,
      page: listBuilds.page,
      pagesRead: listBuilds.pagesRead,
      knownCount: listBuilds.knownCount,
      pending: listBuilds.pending,
      refusedSince: listBuilds.refusedSince,
      createdAt: listBuilds.createdAt,
    })
    .from(listBuilds)
    .innerJoin(sheets, eq(sheets.id, listBuilds.sheetId))
    .innerJoin(workspaces, eq(workspaces.id, sheets.workspaceId))
    .where(eq(listBuilds.id, buildId));
}

export async function readListBuild(database: Database, buildId: string) {
  const [build] = await selectBuild(database, buildId);
  return build;
}

export type Build = NonNullable<Awaited<ReturnType<typeof readListBuild>>>;

export async function lockBuild(
  transaction: Transaction,
  buildId: string,
): Promise<Build | undefined> {
  const [seen] = await selectBuild(transaction, buildId);
  if (seen === undefined) {
    return undefined;
  }
  const { sheetId, workspaceId, usageMonth: month } = seen;
  await transaction
    .select({ id: sheets.id })
    .from(sheets)
    .where(eq(sheets.id, sheetId))
    .for('no key update');
  await lockUsage(transaction, { workspaceId, month });
  await transaction
    .select({ id: listBuilds.id })
    .from(listBuilds)
    .where(eq(listBuilds.id, buildId))
    .for('update');
  const [build] = await selectBuild(transaction, buildId);
  return build;
}

const cellReaders: Partial<Record<LeadField, (person: FoundPerson) => string>> = {
  name: ({ name }) => name,
  job_title: ({ jobTitle }) => jobTitle,
  company: ({ company }) => company,
  industry: ({ industry }) => industry,
  company_size: ({ companySize }) => companySize,
  linkedin_url: ({ linkedinUrl }) => linkedinUrl,
};

function readCell(person: FoundPerson, field: LeadField | null, country: string | null) {
  if (field === 'country') {
    return country ?? '';
  }
  return field === null ? '' : (cellReaders[field]?.(person) ?? '');
}

async function choosePeople(
  transaction: Transaction,
  build: Build,
  people: readonly FoundPerson[],
) {
  const { sheetId, requestedCount, addedCount } = build;
  const columns = await listColumns(transaction, sheetId);
  const inList = createLeadKeyIndex<number>();
  const rowKeys = await listRowKeys(transaction, sheetId, columns);
  for (const [index, keys] of rowKeys.entries()) {
    inList.add(index, keys);
  }
  const usable = people.filter(({ name, company }) => name !== '' && company !== '');
  const candidates = await leaveOutPeople(transaction, { ...build, people: usable });
  const room = Math.min(requestedCount - addedCount, maximumListLeads - rowKeys.length);
  const chosen: FoundPerson[] = [];
  for (const person of candidates) {
    const keys = readPersonKeys(person);
    if (chosen.length < room && inList.find(keys) === undefined) {
      inList.add(rowKeys.length + chosen.length, keys);
      chosen.push(person);
    }
  }
  return { columns, chosen, isFull: chosen.length >= room };
}

async function addPeople(
  transaction: Transaction,
  { workspaceId, sheetId }: Build,
  {
    columns,
    chosen,
    country,
  }: Pick<Awaited<ReturnType<typeof choosePeople>>, 'columns' | 'chosen'> & {
    country: string | null;
  },
) {
  const rows = chosen.map((person) =>
    columns.map(({ field }) => readCell(person, readLeadField(field), country)),
  );
  const found = columns.map(({ field }) =>
    field === 'name' || field === 'country' ? peopleSearchOrigin : null,
  );
  const origins = rows.map(() => found);
  const names = chosen.map(({ name: value }) => ({
    ...{ kind: 'name' as const, value, source: peopleSearchOrigin },
  }));
  await markFoundContacts(transaction, workspaceId, names);
  const rowIds = await appendRows(transaction, sheetId, { columns, rows, origins });
  await indexRows(transaction, { workspaceId, rowIds });
  await recordEvents(transaction, [{ kind: 'lead_joined_list', workspaceId, sheetId, rowIds }]);
  await refreshSheetStats(transaction, { sheetId });
}

export type PeoplePageResult = {
  buildId: string;
  branch: number;
  page: number;
  branchCount: number;
  people: readonly FoundPerson[];
  country?: string | null;
  isLast: boolean;
};

function readNextPage({ branch, page, pagesRead }: Build, isLast: boolean) {
  return {
    branch: isLast ? branch + 1 : branch,
    page: isLast ? 1 : page + 1,
    pagesRead: pagesRead + 1,
  };
}

export async function chargeLeads(
  transaction: Transaction,
  build: Build,
  { total, ...changes }: { total: number } & PgUpdateSetSource<typeof listBuilds>,
) {
  const micros = total * build.priceMicros;
  const next = {
    addedCount: build.addedCount + total,
    reservedMicros: build.reservedMicros - micros,
  };
  await transaction
    .update(listBuilds)
    .set({ ...changes, ...next, spentMicros: sql`${listBuilds.spentMicros} + ${micros}` })
    .where(eq(listBuilds.id, build.id));
  await settleSearchCredits(transaction, {
    kind: build.query === null ? 'people' : 'companies',
    workspaceId: build.workspaceId,
    month: build.usageMonth,
    releasedMicros: micros,
    spentMicros: micros,
  });
  return { ...build, ...next };
}

async function savePage(
  transaction: Transaction,
  build: Build,
  { people, country = null, isLast, branchCount }: PeoplePageResult,
): Promise<BuildStatus> {
  if (build.isListDeleted) {
    await closeBuild(transaction, build, 'cancelled');
    return 'cancelled';
  }
  await lockWorkspaceLeads(transaction, build.workspaceId);
  const { columns, chosen, isFull } = await choosePeople(transaction, build, people);
  if (chosen.length > 0) {
    await addPeople(transaction, build, { columns, chosen, country });
  }
  const next = readNextPage(build, isLast);
  const charged = await chargeLeads(transaction, build, { total: chosen.length, ...next });
  if (!isFull && next.branch < branchCount && next.pagesRead < mostPages) {
    return 'running';
  }
  await closeBuild(transaction, charged, 'finished');
  return 'finished';
}

export function savePeoplePage(
  database: Database,
  found: PeoplePageResult,
): Promise<BuildStatus | undefined> {
  return database.transaction(async (transaction): Promise<BuildStatus | undefined> => {
    const build = await lockBuild(transaction, found.buildId);
    const isExpected =
      build?.status === 'running' && build.branch === found.branch && build.page === found.page;
    return isExpected ? savePage(transaction, build, found) : build?.status;
  });
}

export function stopListBuild(
  database: Database,
  buildId: string,
): Promise<BuildStatus | undefined> {
  return database.transaction(async (transaction) => {
    const build = await lockBuild(transaction, buildId);
    if (build?.status !== 'running') {
      return build?.status;
    }
    const status = build.isListDeleted ? 'cancelled' : 'failed';
    await closeBuild(transaction, build, status);
    return status;
  });
}

export function listRunningBuilds(database: Database) {
  return database
    .select({
      id: listBuilds.id,
      createdAt: listBuilds.createdAt,
      isListDeleted,
    })
    .from(listBuilds)
    .innerJoin(sheets, eq(sheets.id, listBuilds.sheetId))
    .innerJoin(workspaces, eq(workspaces.id, sheets.workspaceId))
    .where(eq(listBuilds.status, 'running'))
    .orderBy(asc(listBuilds.createdAt));
}
