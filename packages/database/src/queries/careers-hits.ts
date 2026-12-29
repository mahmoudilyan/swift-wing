import { matchesJob, readJobKey } from '@swift-wing/shared';
import { and, asc, eq, isNotNull, isNull, notInArray } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { careersPosts } from '../schema/index.ts';
import { recordHit } from './signal-hits.ts';
import { listWatchingSignals, recordForSignals } from './watching-signals.ts';
import type { LockedSignal } from './watching-signals.ts';

type Post = typeof careersPosts.$inferSelect;

export type DeliveredPost =
  { status: 'none' } | { status: 'delivered'; postId: string; started: number; errors: unknown[] };

const giveUpAfterMs = 24 * 60 * 60 * 1000;

async function listWatchers(transaction: Transaction, { domain, title }: Post) {
  const watching = await listWatchingSignals(transaction, { kind: 'job_posted', domain });
  return watching.flatMap(({ id, settings }) =>
    settings.kind === 'job_posted' &&
    matchesJob({ title, text: '' }, { words: settings.words, lookIn: 'title' })
      ? [id]
      : [],
  );
}

async function recordPost(transaction: Transaction, signal: LockedSignal, post: Post, at: Date) {
  const { domain, firstSeenAt, link, notSeenAt, title } = post;
  const isNewForSignal =
    notSeenAt !== null && signal.enabledSince !== null && notSeenAt >= signal.enabledSince;
  if (!isNewForSignal) {
    return undefined;
  }
  const publishedOn = firstSeenAt.toISOString().slice(0, 10);
  return recordHit(transaction, {
    ...{ workspaceId: signal.workspaceId, signalId: signal.id, at },
    dedupeKey: readJobKey({ domain, title, publishedOn }),
    happenedAt: firstSeenAt,
    company: { domain, name: '' },
    person: null,
    facts: { kind: 'job_posted', title, place: '', link, publishedOn },
    source: 'job_post',
  });
}

async function deliver(transaction: Transaction, post: Post, at: Date): Promise<DeliveredPost> {
  const signalIds = await listWatchers(transaction, post);
  const { errors, started } = await recordForSignals(transaction, { signalIds, at }, (...given) =>
    recordPost(...given, post, at),
  );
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
