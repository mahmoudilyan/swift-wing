import { and, eq, exists, gt, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm';
import type { Transaction } from '../create-database.ts';
import { events, leads, sheetRows, sheets, sheetStats } from '../schema/index.ts';
import type { EventCause } from './events.ts';
import { isOneOf } from './id-lists.ts';

type Joining = { leadId: string; personId: string };

type Request = { workspaceId: string; sheetId: string; joining: readonly Joining[] };

const since = sql`coalesce(${sheetStats.syncedAt}, now() - interval '1 hour') - interval '1 minute'`;

function isCausedIn(workspaceId: string) {
  return and(
    eq(events.workspaceId, workspaceId),
    gt(events.depth, 0),
    isNotNull(events.workflowId),
  );
}

function listCausedMoves(transaction: Transaction, { workspaceId, sheetId, joining }: Request) {
  const moved = transaction
    .select({
      rowId: sql<string>`unnest(${events.rowIds})`.as('moved_row_id'),
      workflowId: events.workflowId,
      stepId: events.stepId,
      depth: events.depth,
    })
    .from(events)
    .where(
      and(
        isCausedIn(workspaceId),
        gt(
          events.occurredAt,
          sql`(${transaction.select({ since }).from(sheetStats).where(eq(sheetStats.sheetId, sheetId))})`,
        ),
      ),
    )
    .as('moved');
  return transaction
    .select({
      leadId: sheetRows.leadId,
      personId: leads.personId,
      workflowId: moved.workflowId,
      stepId: moved.stepId,
      depth: moved.depth,
    })
    .from(moved)
    .innerJoin(sheetRows, eq(sheetRows.id, moved.rowId))
    .leftJoin(leads, eq(leads.rowId, moved.rowId))
    .where(
      or(
        isOneOf(
          sheetRows.leadId,
          joining.map(({ leadId }) => leadId),
        ),
        isOneOf(
          leads.personId,
          joining.map(({ personId }) => personId),
        ),
      ),
    );
}

export async function findListCauses(transaction: Transaction, request: Request) {
  const causes = new Map<string, EventCause>();
  if (request.joining.length === 0) {
    return causes;
  }
  for (const move of await listCausedMoves(transaction, request)) {
    const { leadId, personId, workflowId, stepId, depth } = move;
    if (workflowId !== null && stepId !== null) {
      const cause = { workflowId, stepId, depth: depth - 1 };
      for (const key of personId === null ? [leadId] : [leadId, personId]) {
        const known = causes.get(key);
        causes.set(key, known === undefined || known.depth < cause.depth ? cause : known);
      }
    }
  }
  return causes;
}

export async function markCausesRead(transaction: Transaction, workspaceId: string) {
  const unread = transaction
    .select({ id: events.id })
    .from(events)
    .where(and(isCausedIn(workspaceId), sql`${events.occurredAt} > ${since}`));
  const liveLists = transaction
    .select({ id: sheets.id })
    .from(sheets)
    .where(
      and(eq(sheets.workspaceId, workspaceId), eq(sheets.isLive, true), isNull(sheets.deletedAt)),
    );
  await transaction
    .update(sheetStats)
    .set({ syncedAt: sql`clock_timestamp()` })
    .where(and(inArray(sheetStats.sheetId, liveLists), exists(unread)));
}
