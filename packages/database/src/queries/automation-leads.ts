import { leadFields, leadKeys, readEmail, splitName } from '@swift-wing/shared';
import type { LeadFacts, LeadKey } from '@swift-wing/shared';
import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import {
  attempts,
  emailChecks,
  enrichedCells,
  lookups,
  sheetColumns,
  sheetRows,
  sheets,
  workspaces,
} from '../schema/index.ts';
import { isOneOf } from './id-lists.ts';
import { listColumns, readFieldKeys } from './list-columns.ts';
import type { ListColumn } from './list-columns.ts';
import { readLeadValues } from './read-lead-values.ts';

type Reader = Pick<Database, 'select'>;
export type LeadsRequest = { workspaceId: string; sheetId: string; rowIds: readonly string[] };

export type WorkflowLead = {
  rowId: string;
  leadId: string;
  isDeleted: boolean;
  facts: LeadFacts;
  keys: LeadKey[];
  columnsByName: Record<string, string>;
};
export type WorkflowLeads = {
  list: { id: string; name: string; isDeleted: boolean };
  columns: ListColumn[];
  leads: WorkflowLead[];
};

async function listLookedUpRows(database: Reader, rowIds: readonly string[]) {
  const found = await database
    .select({ rowId: enrichedCells.rowId })
    .from(enrichedCells)
    .innerJoin(
      sheetColumns,
      and(
        eq(sheetColumns.id, enrichedCells.columnId),
        eq(sheetColumns.field, 'work_email'),
        isNull(sheetColumns.deletedAt),
      ),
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
        isNull(enrichedCells.editedAt),
        eq(lookups.verification, 'verified'),
      ),
    );
  return new Set(found.map(({ rowId }) => rowId));
}

async function listCheckedEmails(
  database: Reader,
  { workspaceId, emails }: { workspaceId: string; emails: readonly string[] },
) {
  const found = await database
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

type StoredRow = {
  rowId: string;
  leadId: string;
  isDeleted: boolean;
  values: Record<string, string>;
};

function describeLead(
  { values, ...row }: StoredRow,
  columns: readonly ListColumn[],
  isVerified: (rowId: string, email: string) => boolean,
): WorkflowLead {
  const texts = readLeadValues(values, readFieldKeys(columns));
  const { first, last } = splitName(texts.name ?? '');
  const known = leadFields.flatMap((field) => {
    const value = texts[field];
    return value === null ? [] : [[field, value] as const];
  });
  const filled = columns.flatMap(({ id, key, name }) => {
    const value = values[key]?.trim() ?? '';
    return value === '' ? [] : [{ id, name, value }];
  });
  return {
    ...row,
    facts: {
      fields: { ...Object.fromEntries(known), first_name: first, last_name: last },
      columns: Object.fromEntries(filled.map(({ id, value }) => [id, value])),
      isEmailVerified: isVerified(row.rowId, texts.work_email ?? ''),
    },
    keys: leadKeys(texts),
    columnsByName: Object.fromEntries(
      columns.flatMap(({ id, name, field }) => {
        const value = filled.find((column) => column.id === id)?.value;
        return field === null && value !== undefined ? [[name, value]] : [];
      }),
    ),
  };
}

export async function readWorkflowLeads(
  database: Reader,
  { workspaceId, sheetId, rowIds }: LeadsRequest,
): Promise<WorkflowLeads | undefined> {
  const [list] = await database
    .select({
      id: sheets.id,
      name: sheets.name,
      isDeleted: isNotNull(sheets.deletedAt).mapWith(Boolean),
    })
    .from(sheets)
    .innerJoin(workspaces, and(eq(workspaces.id, sheets.workspaceId), isNull(workspaces.deletedAt)))
    .where(and(eq(sheets.id, sheetId), eq(sheets.workspaceId, workspaceId)));
  if (list === undefined) {
    return undefined;
  }
  const columns = await listColumns(database, sheetId);
  const rows = await database
    .select({
      rowId: sheetRows.id,
      leadId: sheetRows.leadId,
      isDeleted: isNotNull(sheetRows.deletedAt).mapWith(Boolean),
      values: sheetRows.values,
    })
    .from(sheetRows)
    .where(and(eq(sheetRows.sheetId, sheetId), isOneOf(sheetRows.id, rowIds)))
    .orderBy(sheetRows.position, sheetRows.id);
  const emailKey = columns.find(({ field }) => field === 'work_email')?.key;
  const emails =
    emailKey === undefined
      ? []
      : rows.flatMap(({ values }) => readEmail(values[emailKey] ?? '') ?? []);
  const lookedUp = await listLookedUpRows(database, rowIds);
  const checked = await listCheckedEmails(database, { workspaceId, emails });
  const isVerified = (rowId: string, email: string) =>
    email !== '' && (lookedUp.has(rowId) || checked.has(readEmail(email) ?? ''));
  return { list, columns, leads: rows.map((row) => describeLead(row, columns, isVerified)) };
}
