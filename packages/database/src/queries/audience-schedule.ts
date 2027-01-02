import type { Platform } from '@swift-wing/shared';
import { and, eq, exists, inArray, isNotNull, isNull, lte, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import {
  audienceAdditions,
  audiences,
  audienceTargets,
  connections,
  dataSource,
  sheetRows,
  sheets,
  sheetStats,
  workspaces,
} from '../schema/index.ts';
import { areRemovalsDue, hasNewOptOuts } from './audience-removals.ts';
import { raiseRevision } from './audience-targets.ts';

type Reader = Pick<Database, 'select'>;
export type AudienceClock = { at: Date; platformsSetUp: readonly Platform[] };

const minute = 60_000;
const quietMs = 2 * minute;
const changeEveryMs = 15 * minute;
const answerWaitMs = 72 * 60 * minute;

function before(at: Date, ms: number) {
  return new Date(at.getTime() - ms);
}

function hasLiveAudience(database: Reader, condition?: SQL) {
  return exists(
    database
      .select({ id: audiences.id })
      .from(audiences)
      .innerJoin(workspaces, eq(workspaces.id, audiences.workspaceId))
      .leftJoin(sheets, eq(sheets.id, audiences.sheetId))
      .where(
        and(
          eq(audiences.id, audienceTargets.audienceId),
          isNull(audiences.deletedAt),
          isNull(workspaces.deletedAt),
          condition,
        ),
      ),
  );
}

const isActive = sql`${audiences.pausedAt} is null and ${sheets.id} is not null
  and ${sheets.deletedAt} is null`;

function hasUsableAccount(
  database: Reader,
  platformsSetUp: readonly Platform[],
  status: 'connected' | 'signed_out' = 'connected',
) {
  const account = database
    .select({ id: connections.id })
    .from(connections)
    .where(
      and(
        eq(connections.workspaceId, audienceTargets.workspaceId),
        eq(connections.platform, audienceTargets.platform),
        eq(connections.externalAccountId, audienceTargets.externalAccountId),
        eq(connections.status, status),
        inArray(connections.platform, [...platformsSetUp]),
      ),
    );
  return and(
    exists(account),
    sql`not exists (select 1 from ${dataSource} where ${dataSource.dataKind} = 'sample')`,
  );
}

export async function requestDailyChecks(database: Database, at: Date): Promise<void> {
  await database.transaction(async (transaction) => {
    const due = await transaction
      .select({ id: audiences.id })
      .from(audiences)
      .innerJoin(workspaces, eq(workspaces.id, audiences.workspaceId))
      .innerJoin(sheets, eq(sheets.id, audiences.sheetId))
      .where(
        and(
          lte(audiences.nextCheckAt, at),
          isNull(audiences.deletedAt),
          isNull(workspaces.deletedAt),
          isActive,
        ),
      )
      .orderBy(audiences.id)
      .for('no key update', { of: audiences });
    if (due.length === 0) {
      return;
    }
    const ids = due.map(({ id }) => id);
    await transaction
      .update(audiences)
      .set({
        nextCheckAt: sql`${audiences.nextCheckAt} + interval '1 day'
          * (floor(extract(epoch from ${at.toISOString()}::timestamptz - ${audiences.nextCheckAt}) / 86400) + 1)`,
      })
      .where(inArray(audiences.id, ids));
    await transaction
      .update(audienceTargets)
      .set(raiseRevision('daily'))
      .where(and(inArray(audienceTargets.audienceId, ids), isNull(audienceTargets.removedAt)));
  });
}

function hasChangedLeads(database: Reader) {
  const isNewer = sql`${sheetStats.changedAt} > ${audienceTargets.listReadAt} - interval '1 minute'`;
  const ownList = database
    .select({ id: audiences.id })
    .from(audiences)
    .innerJoin(sheetStats, eq(sheetStats.sheetId, audiences.sheetId))
    .where(and(eq(audiences.id, audienceTargets.audienceId), isNewer));
  const addedLeads = database
    .select({ rowId: audienceAdditions.rowId })
    .from(audienceAdditions)
    .innerJoin(sheetRows, eq(sheetRows.id, audienceAdditions.rowId))
    .innerJoin(sheetStats, eq(sheetStats.sheetId, sheetRows.sheetId))
    .where(and(eq(audienceAdditions.audienceId, audienceTargets.audienceId), isNewer));
  return sql`(${exists(ownList)} or ${exists(addedLeads)})`;
}

function isQuiet(database: Reader, at: Date) {
  const since = before(at, quietMs).toISOString();
  return exists(
    database
      .select({ id: audiences.id })
      .from(audiences)
      .leftJoin(sheetStats, eq(sheetStats.sheetId, audiences.sheetId))
      .where(
        and(
          eq(audiences.id, audienceTargets.audienceId),
          sql`${sheetStats.changedAt} is null or ${sheetStats.changedAt} <= ${since}`,
        ),
      ),
  );
}

export async function requestChangedLists(database: Database, at: Date): Promise<void> {
  await database
    .update(audienceTargets)
    .set({ changeSeenAt: at })
    .where(
      and(
        isNull(audienceTargets.removedAt),
        isNull(audienceTargets.changeSeenAt),
        isNotNull(audienceTargets.listReadAt),
        hasLiveAudience(database, isActive),
        hasChangedLeads(database),
      ),
    );
  await database
    .update(audienceTargets)
    .set({ ...raiseRevision('change'), changeSeenAt: null })
    .where(
      and(
        isNull(audienceTargets.removedAt),
        isNotNull(audienceTargets.changeSeenAt),
        lte(audienceTargets.listReadAt, before(at, changeEveryMs)),
        eq(audienceTargets.requestedRevision, audienceTargets.syncedRevision),
        hasLiveAudience(database, isActive),
        or(isQuiet(database, at), lte(audienceTargets.changeSeenAt, before(at, changeEveryMs))),
      ),
    );
}

async function requestOptOutSyncs(
  database: Database,
  { at, platformsSetUp }: AudienceClock,
): Promise<string[]> {
  const requested = await database
    .update(audienceTargets)
    .set(raiseRevision('change'))
    .where(
      and(
        isNull(audienceTargets.removedAt),
        isNotNull(audienceTargets.externalAudienceId),
        lte(audienceTargets.listReadAt, before(at, minute)),
        hasNewOptOuts(database),
        hasUsableAccount(database, platformsSetUp),
        eq(audienceTargets.requestedRevision, audienceTargets.syncedRevision),
        hasLiveAudience(database, isActive),
      ),
    )
    .returning({ id: audienceTargets.id });
  return requested.map(({ id }) => id);
}

export async function requestRemovals(database: Database, clock: AudienceClock): Promise<string[]> {
  const { at, platformsSetUp } = clock;
  const isResting = hasLiveAudience(database, sql`not coalesce(${isActive}, false)`);
  const active = await requestOptOutSyncs(database, clock);
  const due = await database
    .select({ id: audienceTargets.id })
    .from(audienceTargets)
    .where(
      and(
        isNull(audienceTargets.removedAt),
        lte(audienceTargets.listReadAt, before(at, minute)),
        or(
          and(
            isResting,
            hasUsableAccount(database, platformsSetUp),
            areRemovalsDue(database, { at, isSignedOut: false }),
          ),
          and(
            hasLiveAudience(database),
            hasUsableAccount(database, platformsSetUp, 'signed_out'),
            areRemovalsDue(database, { at, isSignedOut: true }),
          ),
        ),
      ),
    );
  return [...active, ...due.map(({ id }) => id)];
}

export async function listOpenTargets(
  database: Reader,
  { at, platformsSetUp }: AudienceClock,
): Promise<string[]> {
  const mayChange = or(
    sql`${audienceTargets.requestedKind} <> 'change'`,
    isNull(audienceTargets.listReadAt),
    lte(audienceTargets.listReadAt, before(at, changeEveryMs)),
  );
  const found = await database
    .select({ id: audienceTargets.id })
    .from(audienceTargets)
    .where(
      and(
        sql`${audienceTargets.requestedRevision} > ${audienceTargets.syncedRevision}`,
        isNull(audienceTargets.removedAt),
        mayChange,
        hasLiveAudience(database, isActive),
        hasUsableAccount(database, platformsSetUp),
      ),
    );
  return found.map(({ id }) => id);
}

function isTurn(id: SQL | typeof audienceTargets.id | typeof connections.id, at: Date) {
  return sql`abs(hashtext(${id}::text)::bigint) % 60 = ${at.getUTCMinutes()}`;
}

function isAnswerDue(at: Date) {
  const hourOfTarget = sql`(abs(hashtext(${audienceTargets.id}::text)::bigint) / 60) % 24`;
  return and(
    isTurn(audienceTargets.id, at),
    or(
      sql`${audienceTargets.waitingSince} > ${before(at, answerWaitMs).toISOString()}`,
      sql`${hourOfTarget} = ${at.getUTCHours()}`,
    ),
  );
}

export async function listWaitingTargets(
  database: Reader,
  { at, platformsSetUp }: AudienceClock,
): Promise<string[]> {
  const found = await database
    .select({ id: audienceTargets.id })
    .from(audienceTargets)
    .where(
      and(
        isNotNull(audienceTargets.waitingSince),
        isNotNull(audienceTargets.externalAudienceId),
        isNull(audienceTargets.removedAt),
        isAnswerDue(at),
        hasLiveAudience(database),
        hasUsableAccount(database, platformsSetUp),
      ),
    );
  return found.map(({ id }) => id);
}

export async function listRemovedTargets(database: Reader, at: Date): Promise<string[]> {
  const found = await database
    .select({ id: audienceTargets.id })
    .from(audienceTargets)
    .innerJoin(workspaces, eq(workspaces.id, audienceTargets.workspaceId))
    .where(
      and(
        isNotNull(audienceTargets.removedAt),
        isNull(audienceTargets.goneAt),
        isNull(audienceTargets.removeFailure),
        isNull(workspaces.deletedAt),
        or(
          sql`${audienceTargets.removedAt} > ${before(at, 5 * minute).toISOString()}`,
          isTurn(audienceTargets.id, at),
        ),
      ),
    );
  return found.map(({ id }) => id);
}

export async function listClosingConnections(database: Reader, at: Date): Promise<string[]> {
  const found = await database
    .select({ id: connections.id })
    .from(connections)
    .where(
      and(
        eq(connections.status, 'closing'),
        or(
          sql`${connections.closedAt} > ${before(at, 5 * minute).toISOString()}`,
          isTurn(connections.id, at),
        ),
      ),
    );
  return found.map(({ id }) => id);
}
