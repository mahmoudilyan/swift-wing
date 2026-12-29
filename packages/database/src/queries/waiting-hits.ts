import { findCompanyDomain } from '@swift-wing/shared';
import { and, asc, eq, isNotNull, min, not, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { leads, signalHits, trackedSignals } from '../schema/index.ts';
import { decideAgain, lockSignal, lockSignalsInOrder } from './signal-hits.ts';
import type { NewHit } from './signal-hits.ts';

export type WaitingHit = {
  hitId: string;
  signalId: string;
  isAsking: boolean;
  email: string | null;
  domain: string | null;
};
export type HitAnswer = Pick<WaitingHit, 'hitId' | 'signalId'> & { isCustomer: boolean | null };
export type AnsweredHits = { started: number; errors: unknown[] };

const isWaiting = isNotNull(signalHits.waitingSince);
const isAsking = sql<boolean>`(${trackedSignals.leaveOutCustomers} and ${trackedSignals.enabledSince} is not null)`;

export async function listWaitingWorkspaces(database: Pick<Database, 'select'>): Promise<string[]> {
  const found = await database
    .select({ workspaceId: signalHits.workspaceId })
    .from(signalHits)
    .where(isWaiting)
    .groupBy(signalHits.workspaceId)
    .orderBy(asc(min(signalHits.waitingSince)), asc(signalHits.workspaceId));
  return found.map(({ workspaceId }) => workspaceId);
}

export async function listWaitingHits(
  database: Pick<Database, 'select'>,
  {
    limit,
    skipsAsking = false,
    workspaceId,
  }: { workspaceId: string; limit: number; skipsAsking?: boolean },
): Promise<WaitingHit[]> {
  const found = await database
    .select({
      hitId: signalHits.id,
      signalId: signalHits.signalId,
      isAsking,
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
        skipsAsking ? not(isAsking) : undefined,
      ),
    )
    .orderBy(asc(signalHits.waitingSince), asc(signalHits.id))
    .limit(limit);
  return found.map(({ domain, ...hit }) => ({ ...hit, domain: findCompanyDomain(domain ?? '') }));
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
  { hitId, isCustomer, signalId }: HitAnswer,
) {
  const signal = await lockSignal(transaction, { workspaceId, signalId });
  const waiting = await lockWaitingHit(transaction, { hitId, signalId, workspaceId });
  if (waiting === undefined) {
    return false;
  }
  const hit = toNewHit(waiting, { isCustomer, at });
  const settled = signal && (await decideAgain(transaction, signal, hit));
  const isThisHit = eq(signalHits.id, hitId);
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
