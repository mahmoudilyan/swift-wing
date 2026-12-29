import { sql } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { trackedSignals } from '../schema/index.ts';
import type { careersPages, fundingCompanies } from '../schema/index.ts';
import { isOneOf } from './id-lists.ts';
import { selectWatchedCompanies } from './watched-companies.ts';

export function selectWatchedBy(signalIds: readonly string[]) {
  return sql`${selectWatchedCompanies(isOneOf(trackedSignals.id, signalIds))} as watched`;
}

export async function seedCompanies(
  database: Database,
  table: typeof careersPages | typeof fundingCompanies,
  { at, signalIds }: { at: Date; signalIds: readonly string[] },
): Promise<void> {
  await database.execute(sql`
    insert into ${table} (domain, next_check_at)
    select distinct watched.domain, ${at.toISOString()}::timestamptz
    from ${selectWatchedBy(signalIds)}
    where not exists (select 1 from ${table} where ${table.domain} = watched.domain)
    on conflict do nothing`);
}
