import { leadFieldLabels } from '@swift-wing/shared';
import type { ListSource } from '@swift-wing/shared';
import { and, asc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { leads, sheets, sheetStats } from '../schema/index.ts';
import { cancelSheetBuild } from './build-status.ts';
import { byName } from './by-name.ts';
import { countDoNotContact } from './do-not-contact.ts';
import { endSheetRuns } from './run-control.ts';
import { countLeadCompanies, countLeadPeople } from './lead-preview.ts';
import {
  findNewestBuilds,
  findNewestRuns,
  findRunProgress,
  findRunTotals,
} from './list-activity.ts';
import { addColumns } from './list-columns.ts';
import { refreshSheetStats } from './list-stats.ts';
import { lockList, lockRequest } from './lock-list.ts';
import type { ListRequest } from './lock-list.ts';

const shownIndustries = 1000;
const emptyListFields = ['name', 'company', 'job_title'] as const;

export type ListState =
  'adding' | 'running' | 'paused' | 'ended' | 'stopped' | 'finished' | 'not_run' | 'none';

export type ListSummary = {
  id: string;
  name: string;
  source: ListSource;
  isLive: boolean;
  leadCount: number;
  emailCount: number | null;
  state: ListState;
  buildProgress: { done: number; total: number } | null;
  changedAt: Date;
  spentMicros: number;
};

type Work = {
  isLive: boolean;
  run: { isRunning: boolean; isPaused: boolean } | undefined;
  newestRun: string | undefined;
  newestBuild: string | undefined;
};

function readRunState(newestRun: string): ListState {
  return newestRun === 'finished' ? 'finished' : 'ended';
}

function readState({ isLive, run, newestRun, newestBuild }: Work): ListState {
  const states: [boolean, ListState][] = [
    [isLive, 'none'],
    [newestBuild === 'running', 'adding'],
    [run?.isRunning === true, 'running'],
    [run?.isPaused === true, 'paused'],
  ];
  const current = states.find(([isCurrent]) => isCurrent)?.[1];
  if (current !== undefined) {
    return current;
  }
  if (newestRun !== undefined) {
    return readRunState(newestRun);
  }
  return newestBuild === 'failed' ? 'stopped' : 'not_run';
}

export async function listLists(database: Database, workspaceId: string): Promise<ListSummary[]> {
  const found = await database
    .select({
      id: sheets.id,
      name: sheets.name,
      source: sheets.source,
      isLive: sheets.isLive,
      createdAt: sheets.createdAt,
      leadCount: sheetStats.leadCount,
      emailCount: sheetStats.emailCount,
      changedAt: sheetStats.changedAt,
    })
    .from(sheets)
    .leftJoin(sheetStats, eq(sheetStats.sheetId, sheets.id))
    .where(and(eq(sheets.workspaceId, workspaceId), isNull(sheets.deletedAt)));
  const sheetIds = found.map(({ id }) => id);
  const [totals, newestRuns, newestBuilds] = await Promise.all([
    findRunTotals(database, sheetIds),
    findNewestRuns(database, sheetIds),
    findNewestBuilds(database, sheetIds),
  ]);
  return found.map(({ createdAt, leadCount, changedAt, ...list }) => {
    const run = totals.get(list.id);
    const build = newestBuilds.get(list.id);
    return {
      ...list,
      leadCount: leadCount ?? 0,
      changedAt: changedAt ?? createdAt,
      state: readState({
        isLive: list.isLive,
        run,
        newestRun: newestRuns.get(list.id),
        newestBuild: build?.status,
      }),
      buildProgress: build === undefined ? null : { done: build.done, total: build.total },
      spentMicros: (run?.spentMicros ?? 0) + (build?.spentMicros ?? 0),
    };
  });
}

export function findListProgress(database: Database, sheetIds: readonly string[]) {
  return findRunProgress(database, sheetIds);
}

export type EmptyList = { workspaceId: string; requestId: string; name: string };

export type EmptyListResult = { status: 'created'; listId: string } | { status: 'other_workspace' };

export function createEmptyList(
  database: Database,
  { workspaceId, requestId, name }: EmptyList,
): Promise<EmptyListResult> {
  return database.transaction(async (transaction): Promise<EmptyListResult> => {
    await lockRequest(transaction, requestId);
    const [existing] = await transaction
      .select({ workspaceId: sheets.workspaceId })
      .from(sheets)
      .where(eq(sheets.id, requestId));
    if (existing !== undefined && existing.workspaceId !== workspaceId) {
      return { status: 'other_workspace' };
    }
    if (existing === undefined) {
      await transaction.insert(sheets).values({ id: requestId, workspaceId, name });
      await addColumns(
        transaction,
        requestId,
        emptyListFields.map((field) => ({ field, name: leadFieldLabels[field] })),
      );
      await refreshSheetStats(transaction, { sheetId: requestId });
    }
    return { status: 'created', listId: requestId };
  });
}

export async function renameList(
  database: Database,
  { workspaceId, sheetId, name }: ListRequest & { name: string },
): Promise<boolean> {
  const { rowCount } = await database
    .update(sheets)
    .set({ name })
    .where(
      and(eq(sheets.id, sheetId), eq(sheets.workspaceId, workspaceId), isNull(sheets.deletedAt)),
    );
  return rowCount === 1;
}

export function deleteList(
  database: Database,
  request: ListRequest,
): Promise<{ endedRunIds: string[] } | undefined> {
  return database.transaction(async (transaction) => {
    const list = await lockList(transaction, request);
    if (list === undefined) {
      return undefined;
    }
    await cancelSheetBuild(transaction, request);
    const endedRunIds = await endSheetRuns(transaction, request);
    await transaction
      .update(sheets)
      .set({ deletedAt: sql`clock_timestamp()` })
      .where(eq(sheets.id, list.id));
    return { endedRunIds };
  });
}

export async function findList(
  database: Database,
  { workspaceId, sheetId }: ListRequest,
): Promise<{ id: string; name: string; isLive: boolean } | undefined> {
  const [list] = await database
    .select({ id: sheets.id, name: sheets.name, isLive: sheets.isLive })
    .from(sheets)
    .where(
      and(eq(sheets.id, sheetId), eq(sheets.workspaceId, workspaceId), isNull(sheets.deletedAt)),
    );
  return list;
}

function listIndustries(database: Database, workspaceId: string) {
  const spellings = database
    .selectDistinct({ industry: leads.industry })
    .from(leads)
    .where(and(eq(leads.workspaceId, workspaceId), isNotNull(leads.industry)))
    .as('spellings');
  return database
    .selectDistinctOn([sql`lower(${spellings.industry})`], {
      industry: sql<string>`${spellings.industry}`,
    })
    .from(spellings)
    .orderBy(sql`lower(${spellings.industry})`, byName(spellings.industry))
    .limit(shownIndustries);
}

export async function findBuilderFacts(database: Database, workspaceId: string) {
  const [people, companyCount, doNotContactCount, lists, industries] = await Promise.all([
    countLeadPeople(database, workspaceId),
    countLeadCompanies(database, workspaceId),
    countDoNotContact(database, workspaceId),
    database
      .select({ id: sheets.id, name: sheets.name })
      .from(sheets)
      .where(
        and(
          eq(sheets.workspaceId, workspaceId),
          eq(sheets.isLive, false),
          isNull(sheets.deletedAt),
        ),
      )
      .orderBy(byName(sheets.name), asc(sheets.id)),
    listIndustries(database, workspaceId),
  ]);
  return {
    ...people,
    companyCount,
    doNotContactCount,
    lists,
    industries: industries.map(({ industry }) => industry),
  };
}
