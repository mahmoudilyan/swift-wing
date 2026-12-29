import { companyKeys } from '@swift-wing/shared';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { leadChanges, sheetRows, sheets } from '../schema/index.ts';
import { isOneOf } from './id-lists.ts';
import { listColumns, readFieldKeys } from './list-columns.ts';
import { readLeadValues } from './read-lead-values.ts';

type Source = Pick<Database, 'select' | 'selectDistinct'>;

async function listChangedRows(
  database: Source,
  { workspaceId, sheetId }: { workspaceId: string; sheetId: string | undefined },
) {
  const changes = await database
    .selectDistinct({ sheetId: leadChanges.sheetId, rowId: leadChanges.rowId })
    .from(leadChanges)
    .innerJoin(sheets, eq(sheets.id, leadChanges.sheetId))
    .where(
      and(
        eq(sheets.workspaceId, workspaceId),
        sheetId === undefined ? undefined : eq(sheets.id, sheetId),
        isNull(sheets.deletedAt),
        eq(sheets.isLive, false),
      ),
    );
  const whole = new Set(changes.flatMap((change) => (change.rowId === null ? change.sheetId : [])));
  const rowIds = changes.flatMap(({ rowId, sheetId: changed }) =>
    rowId === null || whole.has(changed) ? [] : [rowId],
  );
  const select = () =>
    database.select({ sheetId: sheetRows.sheetId, values: sheetRows.values }).from(sheetRows);
  const isKept = isNull(sheetRows.deletedAt);
  return [
    ...(whole.size === 0
      ? []
      : await select().where(and(inArray(sheetRows.sheetId, [...whole]), isKept))),
    ...(rowIds.length === 0
      ? []
      : await select().where(and(isOneOf(sheetRows.id, rowIds), isKept))),
  ];
}

export async function listUnindexedCompanies(
  database: Source,
  request: { workspaceId: string; sheetId: string | undefined },
) {
  const rows = await listChangedRows(database, request);
  const found: { domain: string; hasPerson: boolean }[] = [];
  for (const [sheetId, changed] of Map.groupBy(rows, (row) => row.sheetId)) {
    const fieldKeys = readFieldKeys(await listColumns(database, sheetId));
    for (const { values } of changed) {
      const lead = readLeadValues(values, fieldKeys);
      const domain = companyKeys({ company_domain: lead.company_domain })[0]?.key;
      if (domain !== undefined) {
        found.push({ domain, hasPerson: lead.name !== null });
      }
    }
  }
  return found;
}
