import { and, eq, exists, isNull } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import {
  audienceAdditions,
  audiences,
  audienceTargets,
  sheetRows,
  sheets,
} from '../schema/index.ts';
import { raiseRevision } from './audience-targets.ts';

export type AudienceAddition = {
  workspaceId: string;
  audienceId: string;
  rowId: string;
  workflowId: string;
};

function raiseTargets(transaction: Transaction, audienceId: string) {
  return transaction
    .update(audienceTargets)
    .set(raiseRevision('change'))
    .where(and(eq(audienceTargets.audienceId, audienceId), isNull(audienceTargets.removedAt)));
}

async function lockAudience(
  transaction: Transaction,
  { workspaceId, audienceId }: Pick<AudienceAddition, 'audienceId' | 'workspaceId'>,
) {
  const [audience] = await transaction
    .select({ id: audiences.id })
    .from(audiences)
    .where(
      and(
        eq(audiences.id, audienceId),
        eq(audiences.workspaceId, workspaceId),
        isNull(audiences.deletedAt),
      ),
    )
    .for('key share');
  return audience !== undefined;
}

async function isOwnRow(
  transaction: Transaction,
  { workspaceId, rowId }: Pick<AudienceAddition, 'rowId' | 'workspaceId'>,
) {
  const [row] = await transaction
    .select({ id: sheetRows.id })
    .from(sheetRows)
    .innerJoin(sheets, eq(sheets.id, sheetRows.sheetId))
    .where(and(eq(sheetRows.id, rowId), eq(sheets.workspaceId, workspaceId)));
  return row !== undefined;
}

export async function addAudienceMember(
  transaction: Transaction,
  { workspaceId, ...addition }: AudienceAddition,
): Promise<'added' | 'already_there' | 'audience_deleted'> {
  const { audienceId, rowId } = addition;
  if (!(await lockAudience(transaction, { workspaceId, audienceId }))) {
    return 'audience_deleted';
  }
  if (!(await isOwnRow(transaction, { workspaceId, rowId }))) {
    throw new Error('The lead is not in this workspace');
  }
  const { rowCount } = await transaction
    .insert(audienceAdditions)
    .values(addition)
    .onConflictDoNothing();
  if (rowCount === 0) {
    return 'already_there';
  }
  await raiseTargets(transaction, audienceId);
  return 'added';
}

export async function removeAudienceMember(
  transaction: Transaction,
  { workspaceId, audienceId, rowId, workflowId }: AudienceAddition,
): Promise<boolean> {
  const own = transaction
    .select({ id: audiences.id })
    .from(audiences)
    .where(
      and(eq(audiences.id, audienceAdditions.audienceId), eq(audiences.workspaceId, workspaceId)),
    );
  const { rowCount } = await transaction
    .delete(audienceAdditions)
    .where(
      and(
        eq(audienceAdditions.audienceId, audienceId),
        eq(audienceAdditions.rowId, rowId),
        eq(audienceAdditions.workflowId, workflowId),
        exists(own),
      ),
    );
  if (rowCount === 0) {
    return false;
  }
  await raiseTargets(transaction, audienceId);
  return true;
}

export function countAudiencesUsing(
  database: Pick<Database, '$count'>,
  { workspaceId, sheetId }: { workspaceId: string; sheetId: string },
): Promise<number> {
  return database.$count(
    audiences,
    and(
      eq(audiences.workspaceId, workspaceId),
      eq(audiences.sheetId, sheetId),
      isNull(audiences.deletedAt),
    ),
  );
}
