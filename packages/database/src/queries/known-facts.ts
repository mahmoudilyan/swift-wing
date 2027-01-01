import { isSharedByColumns } from '@swift-wing/enrichment';
import { isCompanyFact } from '@swift-wing/shared';
import { and, desc, eq, gt, isNotNull, ne, or, sql } from 'drizzle-orm';
import type { Transaction } from '../create-database.ts';
import { lookups, runs, waterfallVersions } from '../schema/index.ts';

type AskedFact = { runId: string; endpointId: string; inputHash: string };
export type KnownFact = { kind: 'wait' } | { kind: 'known'; value: string | null };

const usableFor = sql`interval '30 days'`;
const longestAnswer = sql`interval '2 minutes'`;

export async function findKnownFact(
  transaction: Transaction,
  { endpointId, inputHash, runId }: AskedFact,
): Promise<KnownFact | undefined> {
  if (!isSharedByColumns(endpointId)) {
    return undefined;
  }
  const [run] = await transaction
    .select({ sheetId: runs.sheetId, output: waterfallVersions.output })
    .from(runs)
    .innerJoin(waterfallVersions, eq(waterfallVersions.id, runs.versionId))
    .where(eq(runs.id, runId));
  if (run === undefined || !isCompanyFact(run.output)) {
    return undefined;
  }
  const isAnswered = and(
    isNotNull(lookups.facts),
    gt(lookups.finishedAt, sql`clock_timestamp() - ${usableFor}`),
  );
  const isOnItsWay = and(
    eq(lookups.status, 'in_progress'),
    gt(
      sql`coalesce(${lookups.sentAt}, ${lookups.createdAt})`,
      sql`clock_timestamp() - ${longestAnswer}`,
    ),
  );
  const [other] = await transaction
    .select({ facts: lookups.facts })
    .from(lookups)
    .innerJoin(runs, eq(runs.id, lookups.runId))
    .innerJoin(waterfallVersions, eq(waterfallVersions.id, runs.versionId))
    .where(
      and(
        eq(runs.sheetId, run.sheetId),
        ne(waterfallVersions.output, run.output),
        eq(lookups.endpointId, endpointId),
        eq(lookups.inputHash, inputHash),
        or(isAnswered, isOnItsWay),
      ),
    )
    .orderBy(desc(isNotNull(lookups.facts)), desc(lookups.finishedAt))
    .limit(1);
  if (other === undefined) {
    return undefined;
  }
  return other.facts === null
    ? { kind: 'wait' }
    : { kind: 'known', value: other.facts[run.output] ?? null };
}
