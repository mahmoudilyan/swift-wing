import { leadFieldLabels, leadFields, maximumListLeads } from '@swift-wing/shared';
import type { RuleGroup } from '@swift-wing/shared';
import { and, countDistinct, eq, isNull, max, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { leads, liveListLeads, sheetRows, sheets } from '../schema/index.ts';
import { recordEvents } from './events.ts';
import type { EventCause } from './events.ts';
import { findListCauses, markCausesRead } from './find-list-causes.ts';
import { findLiveChanges } from './find-live-changes.ts';
import type { LiveChange, LiveList } from './find-live-changes.ts';
import { isOneOf, splitIntoBatches } from './id-lists.ts';
import { matchesRules } from './lead-rules.ts';
import { lockWorkspaceLeads } from './leads.ts';
import { addColumns, ensureFieldColumns, listColumns, readFieldKeys } from './list-columns.ts';
import { refreshSheetStats } from './list-stats.ts';
import { lockRequest } from './lock-list.ts';

const batchSize = 5000;

type SourceLead = NonNullable<LiveChange['lead']>;
type Kept = { lead: SourceLead; rowId: string };

function sortChanges(changes: readonly LiveChange[]) {
  const joining: SourceLead[] = [];
  const kept: Kept[] = [];
  const leavingRowIds: string[] = [];
  for (const { lead, memberRowId } of changes) {
    if (lead !== null) {
      if (memberRowId === null) {
        joining.push(lead);
      } else {
        kept.push({ lead, rowId: memberRowId });
      }
    } else if (memberRowId !== null) {
      leavingRowIds.push(memberRowId);
    }
  }
  return { joining, kept, leavingRowIds };
}

async function removeMembers(transaction: Transaction, rowIds: readonly string[]) {
  if (rowIds.length === 0) {
    return;
  }
  await transaction.delete(liveListLeads).where(isOneOf(liveListLeads.rowId, rowIds));
  await transaction
    .update(sheetRows)
    .set({ deletedAt: sql`clock_timestamp()` })
    .where(and(isOneOf(sheetRows.id, rowIds), isNull(sheetRows.deletedAt)));
}

async function updateMembers(transaction: Transaction, kept: readonly Kept[]) {
  for (const { items } of splitIntoBatches(kept, batchSize)) {
    const rowIds = items.map(({ rowId }) => rowId);
    const values = items.map(({ lead }) => JSON.stringify(lead.values));
    const origins = items.map(({ lead }) => JSON.stringify(lead.origins));
    const sourceRowIds = items.map(({ lead }) => lead.sourceRowId);
    await transaction
      .update(sheetRows)
      .set({
        values: sql`changed.new_values`,
        origins: sql`changed.new_origins`,
        updatedAt: sql`clock_timestamp()`,
      })
      .from(
        sql`unnest(${sql.param(rowIds)}::uuid[], ${sql.param(values)}::jsonb[], ${sql.param(origins)}::jsonb[])
          as changed(row_id, new_values, new_origins)`,
      )
      .where(
        and(
          eq(sheetRows.id, sql`changed.row_id`),
          sql`(${sheetRows.values}, ${sheetRows.origins})
            is distinct from (changed.new_values, changed.new_origins)`,
        ),
      );
    await transaction
      .update(liveListLeads)
      .set({ sourceRowId: sql`changed.new_source_row_id` })
      .from(
        sql`unnest(${sql.param(rowIds)}::uuid[], ${sql.param(sourceRowIds)}::uuid[]) as changed(row_id, new_source_row_id)`,
      )
      .where(eq(liveListLeads.rowId, sql`changed.row_id`));
  }
}

async function chooseLeadIds(
  transaction: Transaction,
  sheetId: string,
  joining: readonly SourceLead[],
) {
  const existing = await transaction
    .select({ leadId: sheetRows.leadId })
    .from(sheetRows)
    .where(
      and(
        eq(sheetRows.sheetId, sheetId),
        isNull(sheetRows.deletedAt),
        isOneOf(
          sheetRows.leadId,
          joining.map(({ leadId }) => leadId),
        ),
      ),
    );
  const taken = new Set(existing.map(({ leadId }) => leadId));
  return joining.map(({ leadId }) => {
    if (taken.has(leadId)) {
      return {};
    }
    taken.add(leadId);
    return { leadId };
  });
}

async function addMembers(
  transaction: Transaction,
  { sheetId, isLive }: { sheetId: string; isLive: boolean },
  joining: readonly SourceLead[],
) {
  if (joining.length === 0) {
    return [];
  }
  const leadIds = await chooseLeadIds(transaction, sheetId, joining);
  const [last] = await transaction
    .select({ position: max(sheetRows.position) })
    .from(sheetRows)
    .where(eq(sheetRows.sheetId, sheetId));
  const firstPosition = (last?.position ?? 0) + 1;
  const rowIds: string[] = [];
  for (const { start, items } of splitIntoBatches(joining, batchSize)) {
    const added = await transaction
      .insert(sheetRows)
      .values(
        items.map(({ origins, values }, index) => ({
          sheetId,
          position: firstPosition + start + index,
          values,
          origins,
          ...leadIds[start + index],
        })),
      )
      .returning({ id: sheetRows.id, position: sheetRows.position });
    const members = added.flatMap(({ id, position }) => {
      const source = joining[position - firstPosition];
      return source === undefined
        ? []
        : [{ sheetId, rowId: id, personId: source.personId, sourceRowId: source.sourceRowId }];
    });
    if (isLive) {
      await transaction.insert(liveListLeads).values(members);
    }
    rowIds.push(...members.map(({ rowId }) => rowId));
  }
  return rowIds;
}

function groupByCause(
  joining: readonly SourceLead[],
  rowIds: readonly string[],
  causes: ReadonlyMap<string, EventCause>,
) {
  const groups = new Map<string, { cause: EventCause | undefined; rowIds: string[] }>();
  for (const [index, { leadId, personId }] of joining.entries()) {
    const rowId = rowIds[index];
    const cause = causes.get(leadId) ?? causes.get(personId);
    const key = JSON.stringify(cause ?? null);
    const group = groups.get(key) ?? { cause, rowIds: [] };
    if (rowId !== undefined) {
      group.rowIds.push(rowId);
    }
    groups.set(key, group);
  }
  return [...groups.values()];
}

async function applyRules(transaction: Transaction, list: LiveList & { isLive: boolean }) {
  const { sheetId, workspaceId } = list;
  const columns = list.isLive
    ? await ensureFieldColumns(transaction, sheetId, leadFields)
    : await listColumns(transaction, sheetId);
  const fieldKeys = readFieldKeys(columns);
  const changes = await findLiveChanges(transaction, list, fieldKeys);
  if (changes.length === 0) {
    return false;
  }
  const { joining, kept, leavingRowIds } = sortChanges(changes);
  await removeMembers(transaction, leavingRowIds);
  await updateMembers(transaction, kept);
  const joinedRowIds = await addMembers(transaction, list, joining);
  const causes = await findListCauses(transaction, { workspaceId, sheetId, joining });
  await recordEvents(transaction, [
    { kind: 'lead_left_list', workspaceId, sheetId, rowIds: leavingRowIds },
    ...groupByCause(joining, joinedRowIds, causes).map(({ cause, rowIds }) => ({
      kind: 'lead_joined_list' as const,
      workspaceId,
      sheetId,
      rowIds,
      ...(cause === undefined ? {} : { cause }),
    })),
  ]);
  await refreshSheetStats(transaction, { sheetId });
  return true;
}

export async function syncLiveLists(transaction: Transaction, workspaceId: string) {
  const lists = await transaction
    .select({ sheetId: sheets.id, rules: sheets.rules })
    .from(sheets)
    .where(
      and(eq(sheets.workspaceId, workspaceId), eq(sheets.isLive, true), isNull(sheets.deletedAt)),
    )
    .orderBy(sheets.id);
  let changedCount = 0;
  for (const { sheetId, rules } of lists) {
    const isChanged =
      rules !== null &&
      (await applyRules(transaction, { sheetId, workspaceId, rules, isLive: true }));
    changedCount += isChanged ? 1 : 0;
  }
  await markCausesRead(transaction, workspaceId);
  return changedCount;
}

export type NewLeadList = {
  workspaceId: string;
  requestId: string;
  name: string;
  rules: RuleGroup;
  isLive: boolean;
};

export type LeadListResult =
  { status: 'created'; listId: string } | { status: 'too_many' | 'other_workspace' };

async function hasTooManyLeads(
  transaction: Transaction,
  { workspaceId, rules }: Pick<NewLeadList, 'workspaceId' | 'rules'>,
) {
  const [found] = await transaction
    .select({ total: countDistinct(leads.personId) })
    .from(leads)
    .where(and(eq(leads.workspaceId, workspaceId), matchesRules(transaction, rules)));
  return (found?.total ?? 0) > maximumListLeads;
}

export function createLeadList(
  database: Database,
  { requestId, ...request }: NewLeadList,
): Promise<LeadListResult> {
  return database.transaction(async (transaction): Promise<LeadListResult> => {
    const { workspaceId, name, rules, isLive } = request;
    await lockRequest(transaction, requestId);
    const [existing] = await transaction
      .select({ workspaceId: sheets.workspaceId })
      .from(sheets)
      .where(eq(sheets.id, requestId));
    if (existing !== undefined) {
      return existing.workspaceId === workspaceId
        ? { status: 'created', listId: requestId }
        : { status: 'other_workspace' };
    }
    await lockWorkspaceLeads(transaction, workspaceId);
    if (await hasTooManyLeads(transaction, request)) {
      return { status: 'too_many' };
    }
    await transaction
      .insert(sheets)
      .values({ id: requestId, workspaceId, name, source: 'leads', isLive, rules });
    await addColumns(
      transaction,
      requestId,
      leadFields.map((field) => ({ field, name: leadFieldLabels[field] })),
    );
    const isFilled = await applyRules(transaction, {
      sheetId: requestId,
      workspaceId,
      rules,
      isLive,
    });
    if (!isFilled) {
      await refreshSheetStats(transaction, { sheetId: requestId });
    }
    return { status: 'created', listId: requestId };
  });
}
