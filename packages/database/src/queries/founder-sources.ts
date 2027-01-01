import { peopleSearchOrigin } from '@swift-wing/shared';
import type { ColumnField, ColumnOutput } from '@swift-wing/shared';
import { and, desc, eq, exists, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import type { Transaction } from '../create-database.ts';
import {
  attempts,
  lookups,
  runs,
  sheetColumns,
  sheetRows,
  sheets,
  waterfallVersions,
} from '../schema/index.ts';
import type { RowOrigins } from './append-rows.ts';
import { foldCell } from './cells.ts';
import type { ListColumn } from './list-columns.ts';

type FileCells = {
  workspaceId: string;
  columns: readonly Pick<ListColumn, 'field'>[];
  rows: readonly (readonly string[])[];
};

type FounderDetail = { field: ColumnField; output: ColumnField & ColumnOutput };
type FileTexts = FounderDetail & { texts: readonly string[] };

const founderDetails: readonly FounderDetail[] = [
  { field: 'name', output: 'founder_name' },
  { field: 'work_email', output: 'personal_email' },
];
const given = sql<string>`given.text`;

function listGiven(texts: readonly string[]) {
  return sql`unnest(${sql.param(texts)}::text[]) as given(text)`;
}

async function findLookupSources(
  transaction: Transaction,
  workspaceId: string,
  { output, texts }: FileTexts,
) {
  const accepted = transaction
    .select({ lookupId: attempts.lookupId })
    .from(attempts)
    .where(and(eq(attempts.lookupId, lookups.id), eq(attempts.outcome, 'accepted')));
  return transaction
    .selectDistinctOn([given], { text: given, origin: lookups.endpointId })
    .from(lookups)
    .innerJoin(runs, eq(runs.id, lookups.runId))
    .innerJoin(sheets, eq(sheets.id, runs.sheetId))
    .innerJoin(waterfallVersions, eq(waterfallVersions.id, runs.versionId))
    .innerJoin(listGiven(texts), sql`${foldCell(given)} = ${foldCell(sql`${lookups.value}`)}`)
    .where(
      and(
        eq(sheets.workspaceId, workspaceId),
        eq(waterfallVersions.output, output),
        isNotNull(lookups.value),
        exists(accepted),
      ),
    )
    .orderBy(given, desc(lookups.finishedAt));
}

async function findCellSources(
  transaction: Transaction,
  workspaceId: string,
  { field, output, texts }: FileTexts,
) {
  const key = sql`${sheetColumns.key}::text`;
  const origin = sql<string>`${sheetRows.origins} ->> ${key}`;
  return transaction
    .selectDistinctOn([given], { text: given, origin })
    .from(sheetRows)
    .innerJoin(sheets, eq(sheets.id, sheetRows.sheetId))
    .innerJoin(sheetColumns, eq(sheetColumns.sheetId, sheetRows.sheetId))
    .innerJoin(
      listGiven(texts),
      sql`${foldCell(given)} = ${foldCell(sql`${sheetRows.values} ->> ${key}`)}`,
    )
    .where(
      and(
        eq(sheets.workspaceId, workspaceId),
        ne(sheetRows.origins, {}),
        or(isNull(sheetColumns.field), inArray(sheetColumns.field, [field, output])),
        ne(origin, peopleSearchOrigin),
      ),
    )
    .orderBy(given, desc(sheetRows.createdAt));
}

async function findSources(
  transaction: Transaction,
  workspaceId: string,
  detail: FileTexts,
): Promise<ReadonlyMap<string, string>> {
  const inCells = await findCellSources(transaction, workspaceId, detail);
  const inLookups = await findLookupSources(transaction, workspaceId, detail);
  return new Map([...inCells, ...inLookups].map(({ origin, text }) => [text, origin]));
}

export async function readFounderSources(
  transaction: Transaction,
  { columns, rows, workspaceId }: FileCells,
): Promise<RowOrigins[] | 'own'> {
  const sources = new Map<number, ReadonlyMap<string, string>>();
  for (const [index, { field }] of columns.entries()) {
    const detail = founderDetails.find((one) => one.field === field);
    if (detail !== undefined) {
      const texts = [...new Set(rows.map((cells) => cells[index] ?? ''))].filter(Boolean);
      const found = await findSources(transaction, workspaceId, { ...detail, texts });
      if (found.size > 0) {
        sources.set(index, found);
      }
    }
  }
  return sources.size === 0
    ? 'own'
    : rows.map((cells) => cells.map((text, index) => sources.get(index)?.get(text) ?? null));
}
