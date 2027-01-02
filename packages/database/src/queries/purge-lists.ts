import { and, asc, eq, lt, notExists, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import {
  leadChanges,
  leads,
  liveListLeads,
  people,
  sheetColumns,
  sheetRows,
  sheets,
} from '../schema/index.ts';
import { lockWorkspaceLeads } from './leads.ts';
import { purgeSheet } from './sheets.ts';

type Old = { before: Date };

const hasContents = sql`(${sheetRows.values} <> '{}'::jsonb or ${sheetRows.origins} <> '{}'::jsonb
  or ${sheetRows.deletedAgreementOn} is not null)`;

export async function purgeLists(database: Database, { before }: Old): Promise<number> {
  const old = await database
    .select({ sheetId: sheets.id, workspaceId: sheets.workspaceId })
    .from(sheets)
    .where(lt(sheets.deletedAt, before))
    .orderBy(asc(sheets.deletedAt));
  let total = 0;
  for (const request of old) {
    total += (await purgeSheet(database, request)) ? 1 : 0;
  }
  return total;
}

function hasNoLeads(database: Pick<Database, 'select'>) {
  const theirLeads = database
    .select({ rowId: leads.rowId })
    .from(leads)
    .where(eq(leads.personId, people.id));
  const theirMembers = database
    .select({ rowId: liveListLeads.rowId })
    .from(liveListLeads)
    .where(eq(liveListLeads.personId, people.id));
  return and(notExists(theirLeads), notExists(theirMembers));
}

export async function purgePeople(database: Database): Promise<number> {
  const workspaces = await database
    .selectDistinct({ id: people.workspaceId })
    .from(people)
    .where(hasNoLeads(database));
  let total = 0;
  for (const { id } of workspaces) {
    const { rowCount } = await database.transaction(async (transaction) => {
      await lockWorkspaceLeads(transaction, id);
      return transaction
        .delete(people)
        .where(and(eq(people.workspaceId, id), hasNoLeads(transaction)));
    });
    total += rowCount ?? 0;
  }
  return total;
}

async function forgetOwnChanges(transaction: Transaction) {
  await transaction.delete(leadChanges).where(sql`${leadChanges}.xmin = pg_current_xact_id()::xid`);
}

function emptyRows(database: Database, sheetId: string, { before }: Old) {
  return database.transaction(async (transaction) => {
    const { rowCount } = await transaction
      .update(sheetRows)
      .set({ values: {}, origins: {}, deletedAgreementOn: null })
      .where(and(eq(sheetRows.sheetId, sheetId), lt(sheetRows.deletedAt, before), hasContents));
    await forgetOwnChanges(transaction);
    return rowCount ?? 0;
  });
}

function emptyColumns(database: Database, sheetId: string, { before }: Old) {
  return database.transaction(async (transaction) => {
    const columns = await transaction
      .select({ key: sheetColumns.key })
      .from(sheetColumns)
      .where(and(eq(sheetColumns.sheetId, sheetId), lt(sheetColumns.deletedAt, before)));
    const keys = sql`${sql.param(columns.map(({ key }) => String(key)))}::text[]`;
    const { rowCount } = await transaction
      .update(sheetRows)
      .set({
        values: sql`${sheetRows.values} - ${keys}`,
        origins: sql`${sheetRows.origins} - ${keys}`,
      })
      .where(
        and(
          eq(sheetRows.sheetId, sheetId),
          sql`(${sheetRows.values} ?| ${keys} or ${sheetRows.origins} ?| ${keys})`,
        ),
      );
    await forgetOwnChanges(transaction);
    return rowCount ?? 0;
  });
}

export async function emptyDeletedValues(database: Database, old: Old): Promise<number> {
  const [rowLists, columnLists] = await Promise.all([
    database
      .selectDistinct({ sheetId: sheetRows.sheetId })
      .from(sheetRows)
      .where(and(lt(sheetRows.deletedAt, old.before), hasContents)),
    database
      .selectDistinct({ sheetId: sheetColumns.sheetId })
      .from(sheetColumns)
      .where(lt(sheetColumns.deletedAt, old.before)),
  ]);
  let total = 0;
  for (const { sheetId } of rowLists) {
    total += await emptyRows(database, sheetId, old);
  }
  for (const { sheetId } of columnLists) {
    total += await emptyColumns(database, sheetId, old);
  }
  return total;
}
