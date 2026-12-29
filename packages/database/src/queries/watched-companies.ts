import { maximumWatchedCompanies } from '@swift-wing/shared';
import { and, eq, gte, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import {
  leads,
  liveListLeads,
  sheets,
  signalHits,
  trackedSignals,
  workspaces,
} from '../schema/index.ts';
import { countActedToday, listLeftOutDomains } from './signal-hits.ts';
import { countAffordable, countWaiting } from './signal-money.ts';
import { canBeChecked } from './technology-checks.ts';

type Reader = Pick<Database, '$count' | 'execute' | 'select' | 'selectDistinct'>;

const dayMs = 24 * 60 * 60 * 1000;

export function selectWatchedCompanies(isWatched: SQL | undefined) {
  return sql`(
    with watching as (
      select ${trackedSignals.sheetId} as sheet_id, ${trackedSignals.id} as signal_id
      from ${trackedSignals}
      inner join ${sheets} on ${sheets.id} = ${trackedSignals.sheetId} and ${sheets.deletedAt} is null
      inner join ${workspaces} on ${workspaces.id} = ${trackedSignals.workspaceId}
        and ${workspaces.deletedAt} is null
      where ${and(isNull(trackedSignals.deletedAt), isWatched)}
    ), listed as (
      select watching.signal_id, ${leads.companyDomain} as domain, ${leads.rowId} as row_id
      from watching inner join ${leads} on ${leads.sheetId} = watching.sheet_id
      union all
      select watching.signal_id, ${leads.companyDomain} as domain, ${leads.rowId} as row_id
      from watching
      inner join ${liveListLeads} on ${liveListLeads.sheetId} = watching.sheet_id
      inner join ${leads} on ${leads.rowId} = ${liveListLeads.sourceRowId}
    ), numbered as (
      select signal_id, domain,
        row_number() over (partition by signal_id order by min(row_id::text), domain) as place
      from listed where ${canBeChecked}
      group by signal_id, domain
    )
    select signal_id, domain from numbered where place <= ${maximumWatchedCompanies}
  )`;
}

export async function listWatchedCompanies(
  database: Pick<Database, 'execute'>,
  { signalId, after, limit }: { signalId: string; after: string; limit: number },
): Promise<string[]> {
  const { rows } = await database.execute<{ domain: string }>(sql`
    select domain from ${selectWatchedCompanies(eq(trackedSignals.id, signalId))} as watched
    where domain collate "C" > ${after}
    order by domain collate "C" limit ${limit}`);
  return rows.map(({ domain }) => domain);
}

async function listResting(
  database: Reader,
  signal: Pick<typeof trackedSignals.$inferSelect, 'id' | 'restDays'>,
  { domains, at }: { domains: readonly string[]; at: Date },
) {
  if (signal.restDays === 0) {
    return [];
  }
  const found = await database
    .selectDistinct({ domain: signalHits.companyDomain })
    .from(signalHits)
    .where(
      and(
        eq(signalHits.signalId, signal.id),
        inArray(signalHits.companyDomain, [...domains]),
        or(
          isNotNull(signalHits.waitingSince),
          and(
            isNull(signalHits.holdReason),
            gte(signalHits.createdAt, new Date(at.getTime() - signal.restDays * dayMs)),
          ),
        ),
      ),
    );
  return found.map(({ domain }) => domain);
}

export type SignalRoom = { companies: string[]; room: number };

export async function readSignalRoom(
  database: Reader,
  { signalId, domains, at }: { signalId: string; domains: readonly string[]; at: Date },
): Promise<SignalRoom> {
  const [signal] = await database
    .select()
    .from(trackedSignals)
    .where(eq(trackedSignals.id, signalId));
  if (signal === undefined || domains.length === 0) {
    return { companies: [], room: 0 };
  }
  const { leaveOutSheetIds: sheetIds, mostPerDay, workspaceId } = signal;
  const [resting, leftOut, actedToday, affordable, waiting] = await Promise.all([
    listResting(database, signal, { domains, at }),
    listLeftOutDomains(database, { workspaceId, sheetIds, domains }),
    countActedToday(database, signalId, at),
    countAffordable(database, { signal, at }),
    countWaiting(database, [signalId]),
  ]);
  return {
    companies: domains.filter((domain) => !resting.includes(domain) && !leftOut.has(domain)),
    room: Math.max(0, Math.min(mostPerDay - actedToday, affordable) - (waiting.get(signalId) ?? 0)),
  };
}
