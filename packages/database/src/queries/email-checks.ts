import { and, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import type { Transaction } from '../create-database.ts';
import {
  attempts,
  emailChecks,
  enrichedCells,
  leads,
  lookups,
  sheetColumns,
} from '../schema/index.ts';
import { isOneOf } from './id-lists.ts';

type RowsRequest = { workspaceId: string; rowIds: readonly string[] };

export async function saveEmailChecks(
  transaction: Transaction,
  { workspaceId, rowIds }: RowsRequest,
): Promise<string[]> {
  const email = sql<string>`lower(btrim(${lookups.value}))`;
  const checkedAt = sql`coalesce(${lookups.finishedAt}, ${lookups.createdAt})`;
  const accepted = transaction
    .selectDistinctOn([email], {
      workspaceId: sql`${workspaceId}::uuid`.as('workspace_id'),
      email: email.as('email'),
      verification: sql`${lookups.verification}`.as('verification'),
      checkedAt: checkedAt.as('checked_at'),
    })
    .from(enrichedCells)
    .innerJoin(
      sheetColumns,
      and(eq(sheetColumns.id, enrichedCells.columnId), eq(sheetColumns.field, 'work_email')),
    )
    .innerJoin(
      attempts,
      and(
        eq(attempts.runId, enrichedCells.valueRunId),
        eq(attempts.rowId, enrichedCells.rowId),
        eq(attempts.outcome, 'accepted'),
      ),
    )
    .innerJoin(lookups, eq(lookups.id, attempts.lookupId))
    .where(
      and(
        isOneOf(enrichedCells.rowId, rowIds),
        isNotNull(lookups.value),
        isNotNull(lookups.verification),
      ),
    )
    .orderBy(email, desc(checkedAt));
  const saved = await transaction
    .insert(emailChecks)
    .select(accepted)
    .onConflictDoUpdate({
      target: [emailChecks.workspaceId, emailChecks.email],
      set: {
        verification: sql`excluded.verification`,
        checkedAt: sql`excluded.checked_at`,
      },
      setWhere: sql`${emailChecks.checkedAt} < excluded.checked_at`,
    })
    .returning({ email: emailChecks.email });
  return saved.map((check) => check.email);
}

export async function listVerifiedEmails(
  transaction: Transaction,
  { workspaceId, emails }: { workspaceId: string; emails: readonly string[] },
): Promise<ReadonlySet<string>> {
  const found = await transaction
    .select({ email: emailChecks.email })
    .from(emailChecks)
    .where(
      and(
        eq(emailChecks.workspaceId, workspaceId),
        eq(emailChecks.verification, 'verified'),
        sql`${emailChecks.email} = any(${sql.param([...emails])}::text[])`,
      ),
    );
  return new Set(found.map(({ email }) => email));
}

export async function markCheckedLeads(
  transaction: Transaction,
  { workspaceId, emails }: { workspaceId: string; emails: readonly string[] },
) {
  if (emails.length === 0) {
    return;
  }
  const verified = await listVerifiedEmails(transaction, { workspaceId, emails });
  const isEmailVerified = sql`${leads.workEmail} = any(${sql.param([...verified])}::text[])`;
  await transaction
    .update(leads)
    .set({ isEmailVerified })
    .where(
      and(
        eq(leads.workspaceId, workspaceId),
        sql`${leads.workEmail} = any(${sql.param([...emails])}::text[])`,
        sql`${leads.isEmailVerified} is distinct from ${isEmailVerified}`,
      ),
    );
}

export async function listOptedOutRows(
  transaction: Transaction,
  { rowIds }: Pick<RowsRequest, 'rowIds'>,
): Promise<string[]> {
  const found = await transaction
    .selectDistinct({ rowId: attempts.rowId })
    .from(attempts)
    .where(and(isOneOf(attempts.rowId, rowIds), inArray(attempts.outcome, ['opted_out'])));
  return found.map(({ rowId }) => rowId);
}
