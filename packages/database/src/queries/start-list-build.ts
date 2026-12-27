import { maximumListLeads, personPriceMicros } from '@swift-wing/shared';
import type { LeadField, RuleGroup } from '@swift-wing/shared';
import { and, eq } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { listBuilds, sheets } from '../schema/index.ts';
import { findCredits, reserveSearchCredits } from './credits.ts';
import type { LeaveOut } from './known-people.ts';
import { ensureFieldColumns } from './list-columns.ts';
import { countRows } from './append-rows.ts';
import { refreshSheetStats } from './list-stats.ts';
import { lockList, lockRequest } from './lock-list.ts';
import { usageMonth } from './usage.ts';

export const peopleFields = [
  'name',
  'job_title',
  'company',
  'company_domain',
  'country',
  'industry',
  'company_size',
  'linkedin_url',
] as const satisfies readonly LeadField[];

export type NewListBuild = LeaveOut & {
  workspaceId: string;
  requestId: string;
  destination: { name: string } | { listId: string };
  rules: RuleGroup;
  peopleCount: number;
  at: Date;
};

export type StartBuildResult =
  | { status: 'started'; buildId: string; listId: string }
  | { status: 'not_enough_credits'; leftMicros: number }
  | {
      status: 'already_adding' | 'live_list' | 'list_full' | 'not_found' | 'other_workspace';
    };

async function findRequest(
  transaction: Transaction,
  { workspaceId, requestId }: NewListBuild,
): Promise<StartBuildResult | undefined> {
  await lockRequest(transaction, requestId);
  const [found] = await transaction
    .select({ buildId: listBuilds.id, listId: sheets.id, workspaceId: sheets.workspaceId })
    .from(listBuilds)
    .innerJoin(sheets, eq(sheets.id, listBuilds.sheetId))
    .where(eq(listBuilds.requestId, requestId));
  if (found === undefined) {
    return undefined;
  }
  const { buildId, listId } = found;
  return found.workspaceId === workspaceId
    ? { status: 'started', buildId, listId }
    : { status: 'other_workspace' };
}

async function findProblem(
  transaction: Transaction,
  { workspaceId, destination }: NewListBuild,
): Promise<StartBuildResult | undefined> {
  if ('name' in destination) {
    return undefined;
  }
  const { listId: sheetId } = destination;
  const list = await lockList(transaction, { workspaceId, sheetId });
  if (list === undefined) {
    return { status: 'not_found' };
  }
  if (list.isLive) {
    return { status: 'live_list' };
  }
  const running = await transaction.$count(
    listBuilds,
    and(eq(listBuilds.sheetId, sheetId), eq(listBuilds.status, 'running')),
  );
  if (running > 0) {
    return { status: 'already_adding' };
  }
  return (await countRows(transaction, sheetId)) >= maximumListLeads
    ? { status: 'list_full' }
    : undefined;
}

async function readLeftMicros(
  transaction: Transaction,
  request: { workspaceId: string; month: string },
) {
  const credits = await findCredits(transaction, request);
  const { allowanceMicros, spentMicros, reservedMicros } = credits ?? {
    allowanceMicros: 0,
    spentMicros: 0,
    reservedMicros: 0,
  };
  return Math.max(0, (allowanceMicros ?? 0) - spentMicros - reservedMicros);
}

async function openList(
  transaction: Transaction,
  { workspaceId, destination, rules }: NewListBuild,
) {
  if ('listId' in destination) {
    return destination.listId;
  }
  const [created] = await transaction
    .insert(sheets)
    .values({ workspaceId, name: destination.name, source: 'people_search', rules })
    .returning({ id: sheets.id });
  if (created === undefined) {
    throw new Error('The list was not created');
  }
  return created.id;
}

export function startListBuild(
  database: Database,
  request: NewListBuild,
): Promise<StartBuildResult> {
  return database.transaction(async (transaction): Promise<StartBuildResult> => {
    const answer =
      (await findRequest(transaction, request)) ?? (await findProblem(transaction, request));
    if (answer !== undefined) {
      return answer;
    }
    const { workspaceId, requestId, rules, leaveOutKnown, leaveOutDoNotContact } = request;
    const month = usageMonth(request.at);
    const micros = request.peopleCount * personPriceMicros;
    if (!(await reserveSearchCredits(transaction, { workspaceId, month, micros }))) {
      const leftMicros = await readLeftMicros(transaction, { workspaceId, month });
      return { status: 'not_enough_credits', leftMicros };
    }
    const listId = await openList(transaction, request);
    await ensureFieldColumns(transaction, listId, peopleFields);
    await refreshSheetStats(transaction, { sheetId: listId });
    const [build] = await transaction
      .insert(listBuilds)
      .values({
        requestId,
        sheetId: listId,
        rules,
        leaveOutKnown,
        leaveOutDoNotContact,
        requestedCount: request.peopleCount,
        priceMicros: personPriceMicros,
        usageMonth: month,
        reservedMicros: micros,
      })
      .returning({ id: listBuilds.id });
    if (build === undefined) {
      throw new Error('The build was not created');
    }
    return { status: 'started', buildId: build.id, listId };
  });
}
