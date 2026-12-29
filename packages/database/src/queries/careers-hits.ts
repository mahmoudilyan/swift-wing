import { matchesJob, readJobKey } from '@swift-wing/shared';
import { and, asc, eq, isNotNull, isNull, notInArray, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { careersPosts, trackedSignals } from '../schema/index.ts';
import { isOneOf } from './id-lists.ts';
import { lockSignalsInOrder, recordHit } from './signal-hits.ts';
import { selectWatchedCompanies } from './watched-companies.ts';

type Post = typeof careersPosts.$inferSelect;
type Signal = Awaited<ReturnType<typeof lockSignalsInOrder>>[number];

export type DeliveredPost =
  { status: 'none' } | { status: 'delivered'; postId: string; started: number; errors: unknown[] };

const giveUpAfterMs = 24 * 60 * 60 * 1000;

async function lockWatchers(transaction: Transaction, { domain, title }: Post, at: Date) {
  const isWatching = and(
    eq(trackedSignals.kind, 'job_posted'),
    isNotNull(trackedSignals.enabledSince),
  );
  const { rows } = await transaction.execute<{ signal_id: string }>(
    sql`select signal_id from ${selectWatchedCompanies(isWatching)} as watched
      where domain = ${domain}`,
  );
  const watching = await transaction
    .select({ id: trackedSignals.id, settings: trackedSignals.settings })
    .from(trackedSignals)
    .where(
      isOneOf(
        trackedSignals.id,
        rows.map(({ signal_id }) => signal_id),
      ),
    );
  const signalIds = watching.flatMap(({ id, settings }) =>
    settings.kind === 'job_posted' &&
    matchesJob({ title, text: '' }, { words: settings.words, lookIn: 'title' })
      ? [id]
      : [],
  );
  return lockSignalsInOrder(transaction, { signalIds, at });
}

async function recordPost(transaction: Transaction, post: Post, signal: Signal, at: Date) {
  const { domain, firstSeenAt, link, notSeenAt, title } = post;
  const isNewForSignal =
    notSeenAt !== null && signal.enabledSince !== null && notSeenAt >= signal.enabledSince;
  if (!isNewForSignal) {
    return false;
  }
  const publishedOn = firstSeenAt.toISOString().slice(0, 10);
  const hit = await recordHit(transaction, {
    ...{ workspaceId: signal.workspaceId, signalId: signal.id, at },
    dedupeKey: readJobKey({ domain, title, publishedOn }),
    happenedAt: firstSeenAt,
    company: { domain, name: '' },
    person: null,
    facts: { kind: 'job_posted', title, place: '', link, publishedOn },
    source: 'job_post',
  });
  return hit.status === 'recorded' && hit.eventId !== null;
}

async function deliver(transaction: Transaction, post: Post, at: Date): Promise<DeliveredPost> {
  const errors: unknown[] = [];
  let started = 0;
  for (const signal of await lockWatchers(transaction, post, at)) {
    try {
      const isStarted = await transaction.transaction((savepoint) =>
        recordPost(savepoint, post, signal, at),
      );
      started += isStarted ? 1 : 0;
    } catch (error) {
      errors.push(error);
    }
  }
  const isOver = at.getTime() - post.firstSeenAt.getTime() > giveUpAfterMs;
  if (errors.length === 0 || isOver) {
    await transaction
      .update(careersPosts)
      .set({ deliveredAt: at })
      .where(eq(careersPosts.id, post.id));
  }
  return { status: 'delivered', postId: post.id, started, errors };
}

export function deliverNextCareersPost(
  database: Database,
  { at, exceptIds }: { at: Date; exceptIds: readonly string[] },
): Promise<DeliveredPost> {
  return database.transaction(async (transaction): Promise<DeliveredPost> => {
    const [post] = await transaction
      .select()
      .from(careersPosts)
      .where(
        and(
          isNull(careersPosts.deliveredAt),
          isNotNull(careersPosts.notSeenAt),
          exceptIds.length === 0 ? undefined : notInArray(careersPosts.id, [...exceptIds]),
        ),
      )
      .orderBy(asc(careersPosts.firstSeenAt), asc(careersPosts.id))
      .limit(1)
      .for('no key update', { skipLocked: true });
    return post === undefined ? { status: 'none' } : deliver(transaction, post, at);
  });
}
