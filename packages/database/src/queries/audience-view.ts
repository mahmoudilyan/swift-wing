import { isBlank, syncPageSize } from '@swift-wing/shared';
import type { AdPlatform, AudienceMatch, Platform, TargetState } from '@swift-wing/shared';
import { and, count, desc, eq, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import {
  audienceAdditions,
  audienceMembers,
  audiences,
  audienceSyncs,
  audienceTargets,
  connections,
  sheets,
  sheetStats,
} from '../schema/index.ts';
import { isKeptTarget } from './audience-targets.ts';
import type { SyncFailure } from './audience-targets.ts';
import { readAudienceLeads } from './audience-leads.ts';
import { listNewestTicks, listUnconfirmed, readMatch } from './audience-ticks.ts';
import type { UnconfirmedPlatform } from './audience-ticks.ts';
import { readDataSource } from './data-source.ts';
import { byName } from './by-name.ts';
import { isLiveConnection } from './live-connection.ts';
import { readCompanyCountries } from './company-countries.ts';
import { listColumns } from './list-columns.ts';

type Reader = Pick<Database, 'select' | 'selectDistinct'>;
type PageReader = Pick<Database, 'select' | 'selectDistinct' | 'selectDistinctOn'>;
type AudienceRequest = {
  workspaceId: string;
  platformsSetUp: readonly Platform[];
  at: Date;
};

export type ShownTarget = {
  id: string;
  platform: AdPlatform;
  accountName: string | null;
  state: TargetState;
  failure: SyncFailure | null;
  matched: { count: number; isExact: boolean } | null;
  leadCount: number;
  leavingCount: number;
  lastSyncedAt: Date | null;
  isConnected: boolean;
  isRemoved: boolean;
};

export type ShownAudience = {
  id: string;
  name: string;
  list: { id: string; name: string; isDeleted: boolean } | null;
  targets: ShownTarget[];
};

const adOrder: readonly Platform[] = ['linkedin', 'meta', 'google_ads'];
const longestWaitMs = 72 * 3_600_000;

type StoredSync = typeof audienceSyncs.$inferSelect;
type StoredTarget = typeof audienceTargets.$inferSelect;
type TargetFacts = {
  target: StoredTarget;
  audience: { pausedAt: Date | null; isListDeleted: boolean; isSample: boolean };
  account: { name: string; status: string } | undefined;
  isSetUp: boolean;
  isSending: boolean;
  leavingCount: number;
  at: Date;
};

function readResultState({ target, at }: TargetFacts): TargetState {
  if (target.matchedCount === null && target.status !== 'too_small') {
    const waitedMs = at.getTime() - (target.waitingSince ?? at).getTime();
    return waitedMs >= longestWaitMs ? 'no_answer' : 'matching';
  }
  return target.status === 'too_small' ? 'too_small' : 'up_to_date';
}

function readAccountState({ account, isSetUp }: TargetFacts): TargetState | undefined {
  if (!isSetUp || account === undefined) {
    return 'disconnected';
  }
  return account.status === 'signed_out' ? 'signed_out' : undefined;
}

function readSyncState(facts: TargetFacts): TargetState {
  const { target, isSending } = facts;
  if (isSending) {
    return 'sending';
  }
  if (target.status === 'failed') {
    return 'failed';
  }
  return target.status === 'making' ? 'sending' : readResultState(facts);
}

function readState(facts: TargetFacts): TargetState {
  const { audience, target } = facts;
  if (target.removeFailure !== null) {
    return 'failed';
  }
  if (audience.isListDeleted) {
    return 'list_deleted';
  }
  const accountState = readAccountState(facts);
  if (accountState !== undefined) {
    return accountState;
  }
  if (audience.isSample) {
    return 'sample_data';
  }
  return audience.pausedAt === null ? readSyncState(facts) : 'paused';
}

const restingStates: readonly TargetState[] = ['paused', 'list_deleted'];

function isConnected(facts: TargetFacts) {
  return readAccountState(facts) === undefined;
}

function readFailure(facts: TargetFacts, state: TargetState) {
  const { leavingCount, target } = facts;
  const isStillThere = restingStates.includes(state) && leavingCount > 0 && isConnected(facts);
  return state === 'failed' || isStillThere ? (target.removeFailure ?? target.failure) : null;
}

function isAdPlatform(platform: Platform): platform is AdPlatform {
  return adOrder.includes(platform);
}

function isWaitingForSync({ requestedKind, requestedRevision, syncedRevision }: StoredTarget) {
  return requestedRevision > syncedRevision && requestedKind !== 'change';
}

function isBusy({ kind, plannedCount }: Pick<StoredSync, 'kind' | 'plannedCount'>) {
  return plannedCount === null ? kind !== 'change' : plannedCount > 0;
}

function showTarget(facts: TargetFacts): ShownTarget[] {
  const { account, leavingCount, target } = facts;
  if (!isAdPlatform(target.platform)) {
    return [];
  }
  const state = readState(facts);
  return [
    {
      id: target.id,
      platform: target.platform,
      accountName: account?.name ?? null,
      state,
      failure: readFailure(facts, state),
      matched:
        target.matchedCount === null
          ? null
          : {
              count: Math.min(target.matchedCount, target.leadCount),
              isExact: target.isMatchedExact ?? true,
            },
      leadCount: target.leadCount,
      leavingCount,
      lastSyncedAt: target.lastSyncedAt,
      isConnected: isConnected(facts),
      isRemoved: target.removedAt !== null,
    },
  ];
}

async function listShownTargets(
  database: Reader,
  { workspaceId, audienceId }: { workspaceId: string; audienceId?: string },
) {
  const [targets, running, accounts, leaving] = await Promise.all([
    database
      .select()
      .from(audienceTargets)
      .where(
        and(
          eq(audienceTargets.workspaceId, workspaceId),
          audienceId === undefined ? undefined : eq(audienceTargets.audienceId, audienceId),
          isKeptTarget(),
        ),
      ),
    database
      .select({
        targetId: audienceSyncs.targetId,
        kind: audienceSyncs.kind,
        plannedCount: audienceSyncs.plannedCount,
      })
      .from(audienceSyncs)
      .innerJoin(audienceTargets, eq(audienceTargets.id, audienceSyncs.targetId))
      .where(
        and(eq(audienceTargets.workspaceId, workspaceId), eq(audienceSyncs.status, 'running')),
      ),
    database
      .select({
        platform: connections.platform,
        name: connections.externalAccountName,
        status: connections.status,
      })
      .from(connections)
      .where(and(eq(connections.workspaceId, workspaceId), isLiveConnection)),
    database
      .select({ targetId: audienceMembers.targetId, count: count() })
      .from(audienceMembers)
      .innerJoin(audienceTargets, eq(audienceTargets.id, audienceMembers.targetId))
      .where(
        and(
          eq(audienceTargets.workspaceId, workspaceId),
          audienceId === undefined ? undefined : eq(audienceTargets.audienceId, audienceId),
          eq(audienceMembers.state, 'pending_remove'),
        ),
      )
      .groupBy(audienceMembers.targetId),
  ]);
  return { targets, running, accounts, leaving };
}

function selectAudiences(
  database: Reader,
  { workspaceId, audienceId }: { workspaceId: string; audienceId?: string },
) {
  return database
    .select({ audience: audiences, list: sheets })
    .from(audiences)
    .leftJoin(sheets, eq(sheets.id, audiences.sheetId))
    .where(
      and(
        eq(audiences.workspaceId, workspaceId),
        audienceId === undefined ? undefined : eq(audiences.id, audienceId),
      ),
    )
    .orderBy(desc(audiences.createdAt), desc(audiences.id));
}

function listLiveTargets(
  targets: readonly StoredTarget[],
  { deletedAt, id }: typeof audiences.$inferSelect,
) {
  return targets
    .filter(
      ({ audienceId, removedAt }) => audienceId === id && removedAt === null && deletedAt === null,
    )
    .toSorted((left, right) => adOrder.indexOf(left.platform) - adOrder.indexOf(right.platform));
}

type StoredAudience = Awaited<ReturnType<typeof selectAudiences>>[number];

async function readAudiences(database: Reader, request: AudienceRequest & { audienceId?: string }) {
  const { platformsSetUp, at } = request;
  const [stored, { targets, running, accounts, leaving }, dataSource] = await Promise.all([
    selectAudiences(database, request),
    listShownTargets(database, request),
    readDataSource(database),
  ]);

  function show({ audience, list }: StoredAudience): ShownAudience {
    const facts = {
      pausedAt: audience.pausedAt,
      isListDeleted: list?.deletedAt !== null,
      isSample: dataSource?.dataKind === 'sample',
    };
    const own = targets
      .filter(({ audienceId }) => audienceId === audience.id)
      .toSorted((left, right) => adOrder.indexOf(left.platform) - adOrder.indexOf(right.platform));
    return {
      id: audience.id,
      name: audience.name,
      list:
        list === null ? null : { id: list.id, name: list.name, isDeleted: list.deletedAt !== null },
      targets: own.flatMap((target) => {
        const sync = running.find(({ targetId }) => targetId === target.id);
        return showTarget({
          target,
          audience: facts,
          account: accounts.find(({ platform }) => platform === target.platform),
          isSetUp: platformsSetUp.includes(target.platform),
          leavingCount: leaving.find(({ targetId }) => targetId === target.id)?.count ?? 0,
          isSending: isWaitingForSync(target) || (sync !== undefined && isBusy(sync)),
          at,
        });
      }),
    };
  }

  return stored
    .map((record) => ({
      record,
      shown: show(record),
      live: listLiveTargets(targets, record.audience),
    }))
    .filter(({ record, shown }) => record.audience.deletedAt === null || shown.targets.length > 0);
}

export async function listAudiences(
  database: Reader,
  request: AudienceRequest,
): Promise<ShownAudience[]> {
  return (await readAudiences(database, request)).map(({ shown }) => shown);
}

export async function listAudienceNames(database: Reader, workspaceId: string): Promise<string[]> {
  const found = await database
    .select({ name: audiences.name })
    .from(audiences)
    .where(and(eq(audiences.workspaceId, workspaceId), isNull(audiences.deletedAt)))
    .orderBy(byName(audiences.name));
  return found.map(({ name }) => name);
}

async function countWithoutEmail(
  database: Reader,
  request: { workspaceId: string; audienceId: string; sheetId: string | null },
) {
  const leads = await readAudienceLeads(database, { ...request, limit: 10_000 });
  return leads.filter(({ isOptedOut, lead }) => !isOptedOut && isBlank(lead.work_email ?? ''))
    .length;
}

export async function findAudienceState(
  database: Reader,
  request: AudienceRequest & { audienceId: string },
): Promise<(ShownAudience & { isPaused: boolean; isDeleted: boolean }) | undefined> {
  const [found] = await readAudiences(database, request);
  if (found === undefined) {
    return undefined;
  }
  const { pausedAt, deletedAt } = found.record.audience;
  return { ...found.shown, isPaused: pausedAt !== null, isDeleted: deletedAt !== null };
}

export async function hasAudience(
  database: Pick<Database, 'select'>,
  { workspaceId, audienceId }: { workspaceId: string; audienceId: string },
): Promise<boolean> {
  const found = await database
    .select({ id: audiences.id })
    .from(audiences)
    .where(
      and(
        eq(audiences.id, audienceId),
        eq(audiences.workspaceId, workspaceId),
        isNull(audiences.deletedAt),
      ),
    );
  return found.length > 0;
}

export type AudiencePage = ShownAudience & {
  match: AudienceMatch;
  isPaused: boolean;
  isDeleted: boolean;
  dailyMinute: number;
  createdByName: string;
  createdAt: Date;
  withoutEmailCount: number;
  emailColumnId: string | null;
  hasCompanyCountries: boolean;
  unconfirmed: UnconfirmedPlatform[];
};

async function hasAdditions(database: Reader, audienceId: string) {
  const found = await database
    .select({ rowId: audienceAdditions.rowId })
    .from(audienceAdditions)
    .where(eq(audienceAdditions.audienceId, audienceId))
    .limit(1);
  return found.length > 0;
}

export async function findAudience(
  database: PageReader,
  request: AudienceRequest & { audienceId: string },
): Promise<AudiencePage | undefined> {
  const { workspaceId, audienceId } = request;
  const [found] = await readAudiences(database, request);
  if (found === undefined) {
    return undefined;
  }
  const { audience } = found.record;
  const { sheetId } = audience;
  const hasList = found.shown.list?.isDeleted === false;
  const match = readMatch(audience);
  const [withoutEmailCount, emailColumnId, companyCountries, newest, canFill] = await Promise.all([
    hasList ? countWithoutEmail(database, { workspaceId, audienceId, sheetId }) : 0,
    findEmailColumn(database, hasList ? sheetId : null),
    readCompanyCountries(database, workspaceId),
    listNewestTicks(database, { workspaceId, audienceId }),
    hasList || hasAdditions(database, audienceId),
  ]);
  return {
    ...found.shown,
    match,
    isPaused: audience.pausedAt !== null,
    isDeleted: audience.deletedAt !== null,
    dailyMinute: audience.dailyMinute,
    createdByName: audience.createdByName,
    createdAt: audience.createdAt,
    withoutEmailCount,
    emailColumnId,
    hasCompanyCountries: companyCountries !== null,
    unconfirmed: canFill ? listUnconfirmed({ newest, match }, found.live) : [],
  };
}

export async function findEmailColumn(
  database: Reader,
  sheetId: string | null,
): Promise<string | null> {
  const columns = sheetId === null ? [] : await listColumns(database, sheetId);
  return (
    columns.find(({ field, kind }) => field === 'work_email' && kind === 'waterfall')?.id ?? null
  );
}

export async function listAudienceSyncs(
  database: Reader,
  {
    workspaceId,
    audienceId,
    before,
  }: { workspaceId: string; audienceId: string; before?: string | undefined },
) {
  const found = await database
    .select({
      id: audienceSyncs.id,
      platform: audienceTargets.platform,
      kind: audienceSyncs.kind,
      status: audienceSyncs.status,
      failure: audienceSyncs.failure,
      startedAt: audienceSyncs.startedAt,
      planned: audienceSyncs.plannedCount,
      added: audienceSyncs.addedCount,
      removed: audienceSyncs.removedCount,
      refused: audienceSyncs.refusedCount,
      notRemoved: audienceSyncs.notRemovedCount,
      leftOut: audienceSyncs.leftOutCount,
    })
    .from(audienceSyncs)
    .innerJoin(audienceTargets, eq(audienceTargets.id, audienceSyncs.targetId))
    .where(
      and(
        eq(audienceTargets.workspaceId, workspaceId),
        eq(audienceTargets.audienceId, audienceId),
        before === undefined ? undefined : lt(audienceSyncs.id, before),
      ),
    )
    .orderBy(desc(audienceSyncs.id))
    .limit(syncPageSize + 1);
  const syncs = found.slice(0, syncPageSize);
  return {
    syncs: syncs.flatMap(({ platform, ...sync }) =>
      isAdPlatform(platform) ? [{ ...sync, platform }] : [],
    ),
    olderBefore: found.length > syncPageSize ? (syncs.at(-1)?.id ?? null) : null,
  };
}

export function listAudienceLists(database: Reader, workspaceId: string) {
  return database
    .select({
      id: sheets.id,
      name: sheets.name,
      leadCount: sql`coalesce(${sheetStats.leadCount}, 0)`.mapWith(Number),
    })
    .from(sheets)
    .leftJoin(sheetStats, eq(sheetStats.sheetId, sheets.id))
    .where(and(eq(sheets.workspaceId, workspaceId), isNull(sheets.deletedAt)))
    .orderBy(desc(sheets.createdAt), desc(sheets.id));
}

export async function sumMatches(database: Reader, workspaceId: string) {
  const found = await database
    .select({
      platform: audienceTargets.platform,
      matched:
        sql`sum(least(${audienceTargets.matchedCount}, ${audienceTargets.usableCount}))`.mapWith(
          Number,
        ),
      usable: sql`sum(${audienceTargets.usableCount})`.mapWith(Number),
    })
    .from(audienceTargets)
    .where(
      and(
        eq(audienceTargets.workspaceId, workspaceId),
        isNotNull(audienceTargets.matchedCount),
        isNull(audienceTargets.removedAt),
        sql`${audienceTargets.status} in ('ready', 'too_small')`,
      ),
    )
    .groupBy(audienceTargets.platform);
  return new Map(found.map(({ platform, ...sums }) => [platform, sums]));
}
