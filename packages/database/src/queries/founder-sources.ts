import type { ColumnField, ColumnOutput } from '@swift-wing/shared';
import { and, desc, eq, exists, isNotNull, sql } from 'drizzle-orm';
import type { Transaction } from '../create-database.ts';
import { attempts, lookups, runs, sheets, waterfallVersions } from '../schema/index.ts';
import type { RowOrigins } from './append-rows.ts';
import { foldCell } from './cells.ts';
import type { ListColumn } from './list-columns.ts';

type FileCells = {
  workspaceId: string;
  columns: readonly Pick<ListColumn, 'field'>[];
  rows: readonly (readonly string[])[];
};

const founderOutputs: Partial<Record<ColumnField, ColumnOutput>> = {
  name: 'founder_name',
  work_email: 'personal_email',
};

async function findSources(
  transaction: Transaction,
  workspaceId: string,
  { output, texts }: { output: ColumnOutput; texts: readonly string[] },
): Promise<ReadonlyMap<string, string>> {
  const accepted = transaction
    .select({ lookupId: attempts.lookupId })
    .from(attempts)
    .where(and(eq(attempts.lookupId, lookups.id), eq(attempts.outcome, 'accepted')));
  const given = sql<string>`given.text`;
  const sources = await transaction
    .selectDistinctOn([given], { text: given, endpointId: lookups.endpointId })
    .from(lookups)
    .innerJoin(runs, eq(runs.id, lookups.runId))
    .innerJoin(sheets, eq(sheets.id, runs.sheetId))
    .innerJoin(waterfallVersions, eq(waterfallVersions.id, runs.versionId))
    .innerJoin(
      sql`unnest(${sql.param(texts)}::text[]) as given(text)`,
      sql`${foldCell(given)} = ${foldCell(sql`${lookups.value}`)}`,
    )
    .where(
      and(
        eq(sheets.workspaceId, workspaceId),
        eq(waterfallVersions.output, output),
        isNotNull(lookups.value),
        exists(accepted),
      ),
    )
    .orderBy(given, desc(lookups.finishedAt));
  return new Map(sources.map(({ endpointId, text }) => [text, endpointId]));
}

export async function readFounderSources(
  transaction: Transaction,
  { columns, rows, workspaceId }: FileCells,
): Promise<RowOrigins[] | 'own'> {
  const sources = new Map<number, ReadonlyMap<string, string>>();
  for (const [index, { field }] of columns.entries()) {
    const output = field === null ? undefined : founderOutputs[field];
    if (output !== undefined) {
      const texts = [...new Set(rows.map((cells) => cells[index] ?? ''))].filter(Boolean);
      const found = await findSources(transaction, workspaceId, { output, texts });
      if (found.size > 0) {
        sources.set(index, found);
      }
    }
  }
  return sources.size === 0
    ? 'own'
    : rows.map((cells) => cells.map((text, index) => sources.get(index)?.get(text) ?? null));
}
