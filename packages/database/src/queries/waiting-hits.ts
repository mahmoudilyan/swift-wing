import { findCompanyDomain, readEmail } from '@swift-wing/shared';
import { and, asc, eq, isNotNull, isNull, lte, min, not, or, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { leads, signalHits, trackedSignals, workspaces } from '../schema/index.ts';
import { decideAgain, lockSignal, lockSignalsInOrder } from './signal-hits.ts';
import type { NewHit } from './signal-hits.ts';

export type WaitingHit = {
  hitId: string;
  signalId: string;
  email: string | null;
  domain: string | null;
};
export type HitAnswer = Pick<WaitingHit, 'hitId' | 'signalId'> & {
  isCustomer: boolean | null;
  askAgainAt?: Date;
};
export type AnsweredHits = { started: number; errors: unknown[] };

const isWaiting = isNotNull(signalHits.waitingSince);
const asksHubspot = sql`(
  ${trackedSignals.leaveOutCustomers} and ${trackedSignals.enabledSince} is not null
  and ${signalHits.happenedAt} >= date_trunc('milliseconds', ${trackedSignals.enabledSince})
)`;

export async function listWaitingWorkspaces(database: Pick<Database, 'select'>): Promise<string[]> {
  const found = await database
    .select({ workspaceId: signalHits.workspaceId })
    .from(signalHits)
    .innerJoin(workspaces, eq(workspaces.id, signalHits.workspaceId))
    .where(and(isWaiting, isNull(workspaces.deletedAt)))
    .groupBy(signalHits.workspaceId)
    .orderBy(asc(min(signalHits.waitingSince)), asc(signalHits.workspaceId));
  return found.map(({ workspaceId }) => workspaceId);
}

export async function listWaitingHits(
  database: Pick<Database, 'select'>,
  {
    at,
    isAsking,
    limit,
    workspaceId,
  }: { workspaceId: string; at: Date; isAsking: boolean; limit: number },
): Promise<WaitingHit[]> {
  const isDue = or(isNull(signalHits.askAgainAt), lte(signalHits.askAgainAt, at));
  const found = await database
    .select({
      hitId: signalHits.id,
      signalId: signalHits.signalId,
      email: sql<string | null>`coalesce(${signalHits.personEmail}, ${leads.workEmail})`,
      domain: signalHits.companyDomain,
    })
    .from(signalHits)
    .innerJoin(trackedSignals, eq(trackedSignals.id, signalHits.signalId))
    .leftJoin(leads, and(eq(leads.sheetId, signalHits.sheetId), eq(leads.rowId, signalHits.rowId)))
    .where(
      and(
        eq(signalHits.workspaceId, workspaceId),
        isWaiting,
        isAsking ? and(asksHubspot, isDue) : not(asksHubspot),
      ),
    )
    .orderBy(asc(signalHits.waitingSince), asc(signalHits.id))
    .limit(limit);
  return found.map(({ domain, email, ...hit }) => ({
    ...hit,
    email: readEmail(email ?? '') ?? null,
    domain: findCompanyDomain(domain ?? ''),
  }));
}

async function lockWaitingHit(
  transaction: Transaction,
  {
    hitId,
    signalId,
    workspaceId,
  }: Pick<WaitingHit, 'hitId' | 'signalId'> & { workspaceId: string },
) {
  const [hit] = await transaction
    .select()
    .from(signalHits)
    .where(
      and(
        eq(signalHits.id, hitId),
        eq(signalHits.signalId, signalId),
        eq(signalHits.workspaceId, workspaceId),
        isWaiting,
      ),
    )
    .for('no key update');
  return hit;
}

function toNewHit(
  { companyDomain, companyName, personEmail, personName, ...hit }: typeof signalHits.$inferSelect,
  { isCustomer, at }: { isCustomer: boolean | null; at: Date },
): NewHit {
  const { dedupeKey, facts, happenedAt, signalId, source, workspaceId } = hit;
  return {
    ...{ dedupeKey, facts, happenedAt, signalId, source, workspaceId, at },
    ...(isCustomer === null ? {} : { isCustomer }),
    company: companyDomain === null ? null : { domain: companyDomain, name: companyName },
    person:
      personName === null && personEmail === null ? null : { name: personName, email: personEmail },
  };
}

async function answerHit(
  transaction: Transaction,
  { workspaceId, at }: { workspaceId: string; at: Date },
  { askAgainAt, hitId, isCustomer, signalId }: HitAnswer,
) {
  const signal = await lockSignal(transaction, { workspaceId, signalId });
  const waiting = await lockWaitingHit(transaction, { hitId, signalId, workspaceId });
  if (waiting === undefined) {
    return false;
  }
  const isThisHit = eq(signalHits.id, hitId);
  if (signal?.enabledSince == null || waiting.happenedAt < signal.enabledSince) {
    await transaction.delete(signalHits).where(isThisHit);
    return false;
  }
  if (askAgainAt !== undefined) {
    await transaction.update(signalHits).set({ askAgainAt }).where(isThisHit);
    return false;
  }
  const hit = toNewHit(waiting, { isCustomer, at });
  const settled = await decideAgain(transaction, signal, hit);
  if (settled === undefined) {
    await transaction.delete(signalHits).where(isThisHit);
    return false;
  }
  await transaction.update(signalHits).set(settled).where(isThisHit);
  return settled.eventId !== null;
}

export function answerWaitingHits(
  database: Database,
  { answers, ...moment }: { workspaceId: string; at: Date; answers: readonly HitAnswer[] },
): Promise<AnsweredHits> {
  return database.transaction(async (transaction) => {
    const signalIds = answers.map(({ signalId }) => signalId);
    await lockSignalsInOrder(transaction, { signalIds, at: moment.at });
    const total: AnsweredHits = { started: 0, errors: [] };
    for (const answer of answers) {
      try {
        const isStarted = await transaction.transaction((savepoint) =>
          answerHit(savepoint, moment, answer),
        );
        total.started += isStarted ? 1 : 0;
      } catch (error) {
        total.errors.push(error);
      }
    }
    return total;
  });
}
