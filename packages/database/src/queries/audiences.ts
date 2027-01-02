import { listUsedWays } from '@swift-wing/shared';
import type { AdPlatform, AudienceInput } from '@swift-wing/shared';
import { and, asc, eq, inArray, isNotNull, isNull, notInArray, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { audiences, audienceTargets, connections, sheets } from '../schema/index.ts';
import { raiseRevision } from './audience-targets.ts';
import {
  findUnstoredTicks,
  giveTicks,
  listAudiencePlatforms,
  readMatch,
} from './audience-ticks.ts';
import { hasAudience } from './audience-view.ts';
import { findOtherAnswer, saveFirstAnswer } from './company-countries.ts';
import type { FirstAnswerProblem } from './company-countries.ts';
import { lockRequest } from './lock-list.ts';

type AudienceReference = { workspaceId: string; audienceId: string };
type Person = { userId: string; userName: string };
type Problem = 'name_taken' | { notConnected: AdPlatform } | FirstAnswerProblem;

export type NewAudience = AudienceInput & {
  workspaceId: string;
  requestId: string;
  sheetId: string;
  dailyMinute: number;
  nextCheckAt: Date;
  person: Person;
  at: Date;
};

export type CreatedAudience =
  | { status: 'created'; audienceId: string; targetIds: string[] }
  | { status: 'repeated'; audienceId: string; targetIds: string[] }
  | { status: 'list_not_found' }
  | { status: 'refused'; problem: Problem };

function lockNames(transaction: Transaction, workspaceId: string) {
  return transaction.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`audience names ${workspaceId}`}, 0))`,
  );
}

async function isNameTaken(
  transaction: Transaction,
  { workspaceId, name, exceptId }: { workspaceId: string; name: string; exceptId?: string },
) {
  const found = await transaction
    .select({ id: audiences.id })
    .from(audiences)
    .where(
      and(
        eq(audiences.workspaceId, workspaceId),
        sql`lower(${audiences.name}) = lower(${name})`,
        isNull(audiences.deletedAt),
      ),
    );
  return found.some(({ id }) => id !== exceptId);
}

async function listAccounts(
  transaction: Transaction,
  { workspaceId, platforms }: { workspaceId: string; platforms: readonly AdPlatform[] },
) {
  const found = await transaction
    .select({ platform: connections.platform, externalAccountId: connections.externalAccountId })
    .from(connections)
    .where(
      and(
        eq(connections.workspaceId, workspaceId),
        eq(connections.status, 'connected'),
        inArray(connections.platform, [...platforms]),
      ),
    )
    .orderBy(asc(connections.id))
    .for('share');
  return platforms.map((platform) => ({
    platform,
    externalAccountId: found.find((account) => account.platform === platform)?.externalAccountId,
  }));
}

type TargetPlatforms = {
  workspaceId: string;
  audienceId: string;
  platforms: readonly AdPlatform[];
};

async function addTargets(
  transaction: Transaction,
  { workspaceId, audienceId, platforms }: TargetPlatforms,
): Promise<{ targetIds: string[] } | { notConnected: AdPlatform }> {
  if (platforms.length === 0) {
    return { targetIds: [] };
  }
  const accounts = await listAccounts(transaction, { workspaceId, platforms });
  const missing = accounts.find(({ externalAccountId }) => externalAccountId === undefined);
  if (missing !== undefined) {
    return { notConnected: missing.platform };
  }
  const added = await transaction
    .insert(audienceTargets)
    .values(
      accounts.map(({ platform, externalAccountId = '' }) => ({
        workspaceId,
        audienceId,
        platform,
        externalAccountId,
      })),
    )
    .returning({ id: audienceTargets.id });
  return { targetIds: added.map(({ id }) => id) };
}

async function findRequest(
  transaction: Transaction,
  { workspaceId, requestId }: { workspaceId: string; requestId: string },
) {
  const [found] = await transaction
    .select({ id: audiences.id })
    .from(audiences)
    .where(and(eq(audiences.requestId, requestId), eq(audiences.workspaceId, workspaceId)));
  return found?.id;
}

async function isLiveList(
  transaction: Transaction,
  { workspaceId, sheetId }: { workspaceId: string; sheetId: string },
) {
  const [list] = await transaction
    .select({ id: sheets.id })
    .from(sheets)
    .where(
      and(eq(sheets.id, sheetId), eq(sheets.workspaceId, workspaceId), isNull(sheets.deletedAt)),
    )
    .for('key share');
  return list !== undefined;
}

class Refusal extends Error {
  readonly problem: Problem;

  constructor(problem: Problem) {
    super('The audience was refused');
    this.problem = problem;
  }
}

class AudienceGone extends Error {}

type AnswerRequest = Pick<AudienceInput, 'companyCountries' | 'platforms'> & {
  workspaceId: string;
  person: Person;
  at: Date;
};

async function requireAnswer(
  transaction: Transaction,
  { workspaceId, platforms, companyCountries, person, at }: AnswerRequest,
) {
  await listAccounts(transaction, { workspaceId, platforms });
  const problem = await saveFirstAnswer(transaction, {
    workspaceId,
    countries: companyCountries,
    person,
    at,
  });
  if (problem !== undefined) {
    throw new Refusal(problem);
  }
}

async function takeTargets(transaction: Transaction, request: TargetPlatforms) {
  const added = await addTargets(transaction, request);
  if ('notConnected' in added) {
    throw new Refusal(added);
  }
  return added.targetIds;
}

async function answerRefusal<Result>(change: Promise<Result>) {
  try {
    return await change;
  } catch (error) {
    if (error instanceof Refusal) {
      return { status: 'refused' as const, problem: error.problem };
    }
    throw error;
  }
}

async function giveMissedTicks(
  transaction: Transaction,
  request: AudienceReference & AudienceInput & { person: Person; sheetId: string },
): Promise<string[]> {
  const audience = await lockAudience(transaction, request);
  if (audience?.sheetId !== request.sheetId) {
    return [];
  }
  const platforms = await listAudiencePlatforms(transaction, audience.id);
  const match = readMatch(audience);
  const seenWays = listUsedWays(request.platforms, request.match);
  const wasSeen =
    platforms.every((platform) => request.platforms.includes(platform)) &&
    listUsedWays(platforms, match).every((way) => seenWays.includes(way));
  const stored = { ...request, name: audience.name, match, platforms };
  const ticks = await findUnstoredTicks(transaction, stored);
  const hasNew = ticks.answers.length > 0 || ticks.usNotice || ticks.google;
  if (!wasSeen || !hasNew) {
    return [];
  }
  await giveTicks(transaction, { ...stored, ticks });
  return requestTargets(transaction, audience.id);
}

export function createAudience(
  database: Database,
  { requestId, sheetId, dailyMinute, nextCheckAt, ...request }: NewAudience,
): Promise<CreatedAudience> {
  const { workspaceId, name, platforms, match, person } = request;
  const created = database.transaction(async (transaction): Promise<CreatedAudience> => {
    await lockRequest(transaction, requestId);
    const earlier = await findRequest(transaction, { workspaceId, requestId });
    if (earlier !== undefined) {
      const problem = await findOtherAnswer(transaction, {
        workspaceId,
        countries: request.companyCountries,
      });
      if (problem !== undefined) {
        return { status: 'refused', problem };
      }
      const reference = { workspaceId, audienceId: earlier };
      const targetIds = await giveMissedTicks(transaction, { ...request, ...reference, sheetId });
      return { status: 'repeated', audienceId: earlier, targetIds };
    }
    if (!(await isLiveList(transaction, { workspaceId, sheetId }))) {
      return { status: 'list_not_found' };
    }
    await lockNames(transaction, workspaceId);
    if (await isNameTaken(transaction, { workspaceId, name })) {
      return { status: 'refused', problem: 'name_taken' };
    }
    await requireAnswer(transaction, request);
    const [audience] = await transaction
      .insert(audiences)
      .values({
        workspaceId,
        sheetId,
        requestId,
        name,
        matchesName: match.name,
        matchesEmail: match.email,
        matchesPhone: match.phone,
        dailyMinute,
        nextCheckAt,
        createdBy: person.userId,
        createdByName: person.userName,
      })
      .returning({ id: audiences.id });
    if (audience === undefined) {
      throw new Error('The audience was not created');
    }
    const reference = { workspaceId, audienceId: audience.id };
    const targetIds = await takeTargets(transaction, { ...reference, platforms });
    await giveTicks(transaction, { ...request, ...reference });
    return { status: 'created', audienceId: audience.id, targetIds };
  });
  return answerRefusal(created);
}

async function lockAudience(
  transaction: Transaction,
  { workspaceId, audienceId }: AudienceReference,
) {
  const [audience] = await transaction
    .select()
    .from(audiences)
    .where(
      and(
        eq(audiences.id, audienceId),
        eq(audiences.workspaceId, workspaceId),
        isNull(audiences.deletedAt),
      ),
    )
    .for('no key update');
  return audience;
}

function isLiveTarget(audienceId: string) {
  return and(eq(audienceTargets.audienceId, audienceId), isNull(audienceTargets.removedAt));
}

export type ChangedAudience =
  | { status: 'changed'; targetIds: string[]; removedTargetIds: string[] }
  | { status: 'not_found' }
  | { status: 'refused'; problem: Problem };

function isStuckTarget(audienceId: string) {
  return and(
    eq(audienceTargets.audienceId, audienceId),
    isNotNull(audienceTargets.removedAt),
    isNotNull(audienceTargets.removeFailure),
    isNull(audienceTargets.goneAt),
  );
}

async function takeBackTargets(transaction: Transaction, request: TargetPlatforms) {
  const { audienceId, platforms } = request;
  const stuck = await transaction
    .select()
    .from(audienceTargets)
    .where(and(isStuckTarget(audienceId), inArray(audienceTargets.platform, [...platforms])))
    .orderBy(asc(audienceTargets.id))
    .for('no key update');
  const accounts = stuck.length === 0 ? [] : await listAccounts(transaction, request);
  const targetIds = accounts.flatMap(({ externalAccountId, platform }) => {
    const target = stuck.findLast(
      (other) => other.platform === platform && other.externalAccountId === externalAccountId,
    );
    return target === undefined ? [] : [target.id];
  });
  return transaction
    .update(audienceTargets)
    .set({ removedAt: null, removeFailure: null, ...raiseRevision('manual') })
    .where(inArray(audienceTargets.id, targetIds))
    .returning({ id: audienceTargets.id, platform: audienceTargets.platform });
}

async function changeTargets(
  transaction: Transaction,
  { at, ...request }: TargetPlatforms & { at: Date },
) {
  const { audienceId, platforms } = request;
  const removed = await transaction
    .update(audienceTargets)
    .set({ removedAt: at })
    .where(and(isLiveTarget(audienceId), notInArray(audienceTargets.platform, [...platforms])))
    .returning({ id: audienceTargets.id });
  const kept = await transaction
    .update(audienceTargets)
    .set(raiseRevision('manual'))
    .where(isLiveTarget(audienceId))
    .returning({ id: audienceTargets.id, platform: audienceTargets.platform });
  const leftOut = platforms.filter((name) => kept.every(({ platform }) => platform !== name));
  const back = await takeBackTargets(transaction, { ...request, platforms: leftOut });
  const added = await takeTargets(transaction, {
    ...request,
    platforms: leftOut.filter((name) => back.every(({ platform }) => platform !== name)),
  });
  return {
    targetIds: [...[...kept, ...back].map(({ id }) => id), ...added],
    removedTargetIds: removed.map(({ id }) => id),
  };
}

export async function changeAudience(
  database: Database,
  request: AudienceReference & AudienceInput & { person: Person; at: Date },
): Promise<ChangedAudience> {
  const { workspaceId, audienceId, name, platforms, match, at } = request;
  const changed = database.transaction(async (transaction): Promise<ChangedAudience> => {
    await lockNames(transaction, workspaceId);
    if (!(await hasAudience(transaction, request))) {
      return { status: 'not_found' };
    }
    if (await isNameTaken(transaction, { workspaceId, name, exceptId: audienceId })) {
      return { status: 'refused', problem: 'name_taken' };
    }
    await requireAnswer(transaction, request);
    if ((await lockAudience(transaction, request)) === undefined) {
      throw new AudienceGone();
    }
    await transaction
      .update(audiences)
      .set({
        name,
        matchesName: match.name,
        matchesEmail: match.email,
        matchesPhone: match.phone,
      })
      .where(eq(audiences.id, audienceId));
    const targets = await changeTargets(transaction, { workspaceId, audienceId, platforms, at });
    await giveTicks(transaction, request);
    return { status: 'changed', ...targets };
  });
  try {
    return await answerRefusal(changed);
  } catch (error) {
    if (error instanceof AudienceGone) {
      return { status: 'not_found' };
    }
    throw error;
  }
}

export async function pauseAudience(
  database: Database,
  { workspaceId, audienceId, at }: AudienceReference & { at: Date },
): Promise<boolean> {
  return database.transaction(async (transaction) => {
    const audience = await lockAudience(transaction, { workspaceId, audienceId });
    if (audience?.pausedAt === null) {
      await transaction.update(audiences).set({ pausedAt: at }).where(eq(audiences.id, audienceId));
    }
    return audience !== undefined;
  });
}

export function resumeAudience(
  database: Database,
  reference: AudienceReference,
): Promise<string[] | undefined> {
  return database.transaction(async (transaction) => {
    const audience = await lockAudience(transaction, reference);
    if (audience === undefined) {
      return undefined;
    }
    if (audience.pausedAt === null) {
      return [];
    }
    await transaction
      .update(audiences)
      .set({ pausedAt: null })
      .where(eq(audiences.id, audience.id));
    return requestTargets(transaction, audience.id);
  });
}

async function requestTargets(transaction: Transaction, audienceId: string) {
  const requested = await transaction
    .update(audienceTargets)
    .set(raiseRevision('manual'))
    .where(isLiveTarget(audienceId))
    .returning({ id: audienceTargets.id });
  return requested.map(({ id }) => id);
}

export function requestAudienceSync(
  database: Database,
  reference: AudienceReference,
): Promise<string[] | undefined> {
  return database.transaction(async (transaction) => {
    const audience = await lockAudience(transaction, reference);
    return audience && requestTargets(transaction, audience.id);
  });
}

export function repeatRemovals(
  database: Database,
  { at, ...reference }: AudienceReference & { at: Date },
): Promise<string[] | undefined> {
  return database.transaction(async (transaction) => {
    const audience = await lockAudience(transaction, reference);
    if (audience === undefined) {
      return undefined;
    }
    const repeated = await transaction
      .update(audienceTargets)
      .set({ removedAt: at, removeFailure: null })
      .where(isStuckTarget(audience.id))
      .returning({ id: audienceTargets.id });
    return repeated.map(({ id }) => id);
  });
}

export function deleteAudience(
  database: Database,
  { workspaceId, audienceId, at }: AudienceReference & { at: Date },
): Promise<string[] | undefined> {
  return database.transaction(async (transaction) => {
    const [audience] = await transaction
      .update(audiences)
      .set({ deletedAt: sql`coalesce(${audiences.deletedAt}, ${at.toISOString()})` })
      .where(and(eq(audiences.id, audienceId), eq(audiences.workspaceId, workspaceId)))
      .returning({ id: audiences.id });
    if (audience === undefined) {
      return undefined;
    }
    const removed = await transaction
      .update(audienceTargets)
      .set({
        removedAt: sql`coalesce(${audienceTargets.removedAt}, ${at.toISOString()})`,
        removeFailure: null,
      })
      .where(and(eq(audienceTargets.audienceId, audienceId), isNull(audienceTargets.goneAt)))
      .returning({ id: audienceTargets.id });
    return removed.map(({ id }) => id);
  });
}
