import { decideDataKind } from '@swift-wing/enrichment';
import type { DataSourceMode } from '@swift-wing/enrichment';
import { eq, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { dataSource, listBuilds, lookups } from '../schema/index.ts';
import type { dataSourceProblem } from '../schema/index.ts';

export type DataSourceProblem = (typeof dataSourceProblem.enumValues)[number];
export type DataSourceClaim = ReturnType<typeof decideDataKind>['result'];

const onlyRow = eq(dataSource.id, 1);

async function hasPaidRecords(transaction: Transaction) {
  const [[lookup], [build]] = await Promise.all([
    transaction.select({ id: lookups.id }).from(lookups).limit(1),
    transaction.select({ id: listBuilds.id }).from(listBuilds).limit(1),
  ]);
  return lookup !== undefined || build !== undefined;
}

export function claimDataSource(
  database: Database,
  { mode, at }: { mode: DataSourceMode; at: Date },
): Promise<DataSourceClaim> {
  return database.transaction(async (transaction) => {
    await transaction.insert(dataSource).values({ mode: 'off', seenAt: at }).onConflictDoNothing();
    const [held] = await transaction
      .select({ dataKind: dataSource.dataKind })
      .from(dataSource)
      .where(onlyRow)
      .for('update');
    const dataKind = held?.dataKind ?? null;
    const decision = decideDataKind({
      mode,
      dataKind,
      hasPaidRecords: dataKind === null && (await hasPaidRecords(transaction)),
    });
    if (decision.result === 'claimed') {
      await transaction
        .update(dataSource)
        .set({ mode, dataKind: decision.dataKind, seenAt: at })
        .where(onlyRow);
    }
    return decision.result;
  });
}

export async function reportDataSourceProblem(
  database: Pick<Database, 'update'>,
  { problem, at }: { problem: DataSourceProblem | null; at: Date },
): Promise<boolean> {
  const { rowCount } = await database
    .update(dataSource)
    .set({ problem, problemAt: problem === null ? null : at })
    .where(sql`${onlyRow} and ${dataSource.problem} is distinct from ${problem}`);
  return rowCount === 1;
}

export async function readDataSource(database: Pick<Database, 'select'>) {
  const [found] = await database
    .select({
      mode: dataSource.mode,
      dataKind: dataSource.dataKind,
      problem: dataSource.problem,
    })
    .from(dataSource)
    .where(onlyRow);
  return found ?? null;
}
