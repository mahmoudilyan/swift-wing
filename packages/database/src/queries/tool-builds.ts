import { sql, eq } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { listBuilds } from '../schema/index.ts';
import { closeBuild } from './build-status.ts';
import { settleSearchCredits } from './credits.ts';
import { lockBuild } from './list-builds.ts';
import type { Build, BuildStatus } from './list-builds.ts';

export type ToolCompaniesFound = {
  buildId: string;
  index: number;
  domains: readonly string[];
  isLast: boolean;
  costMicros: number;
};

async function savePage(
  transaction: Transaction,
  build: Build,
  { costMicros, domains, isLast }: ToolCompaniesFound,
) {
  const limit = build.companyLimit ?? 0;
  const known = new Set(build.companyPages.flat());
  const found = domains.filter((domain) => !known.has(domain)).slice(0, limit - build.companyCount);
  const companyCount = build.companyCount + found.length;
  const micros = found.length * build.companyPriceMicros;
  await transaction
    .update(listBuilds)
    .set({
      companyCount,
      companyPages: [...build.companyPages, found],
      hasAllCompanies: isLast || companyCount >= limit,
      costMicros: sql`${listBuilds.costMicros} + ${costMicros}`,
      reservedMicros: build.reservedMicros - micros,
      spentMicros: sql`${listBuilds.spentMicros} + ${micros}`,
    })
    .where(eq(listBuilds.id, build.id));
  await settleSearchCredits(transaction, {
    kind: 'companies',
    workspaceId: build.workspaceId,
    month: build.usageMonth,
    releasedMicros: micros,
    spentMicros: micros,
  });
}

export function saveToolCompanies(
  database: Database,
  found: ToolCompaniesFound,
): Promise<BuildStatus | undefined> {
  return database.transaction(async (transaction): Promise<BuildStatus | undefined> => {
    const build = await lockBuild(transaction, found.buildId);
    if (build?.status !== 'running') {
      return build?.status;
    }
    if (build.isListDeleted) {
      await closeBuild(transaction, build, 'cancelled');
      return 'cancelled';
    }
    if (build.companyPages.length === found.index && !build.hasAllCompanies) {
      await savePage(transaction, build, found);
    }
    return 'running';
  });
}
