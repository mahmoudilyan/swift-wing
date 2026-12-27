import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Transaction } from '../create-database.ts';
import { sheets } from '../schema/index.ts';

export type ListRequest = { workspaceId: string; sheetId: string };

export async function lockList(transaction: Transaction, { workspaceId, sheetId }: ListRequest) {
  const [list] = await transaction
    .select({ id: sheets.id, name: sheets.name, isLive: sheets.isLive })
    .from(sheets)
    .where(
      and(eq(sheets.id, sheetId), eq(sheets.workspaceId, workspaceId), isNull(sheets.deletedAt)),
    )
    .for('no key update');
  return list;
}

export async function lockRequest(transaction: Transaction, requestId: string) {
  await transaction.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`request ${requestId.toLowerCase()}`}, 0))`,
  );
}
