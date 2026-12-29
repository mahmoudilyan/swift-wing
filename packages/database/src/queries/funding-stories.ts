import { findFirstNews, findSameRound } from '@swift-wing/shared';
import type { DatedRound } from '@swift-wing/shared';
import { and, asc, eq, gt, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import {
  fundingCompanies,
  fundingRounds,
  fundingStories,
  trackedSignals,
} from '../schema/index.ts';
import { selectWatchedBy } from './seed-companies.ts';

type Story = typeof fundingStories.$inferSelect;
export type StoryClaim = Pick<
  Story,
  'amounts' | 'attempts' | 'domain' | 'firstPublishedAt' | 'id' | 'lastPublishedAt' | 'timesAsked'
>;
type Place = { claimId: string; storyId: string };

const isUnclaimed = { claimId: null, claimedUntil: null };

export function claimFundingStories(
  database: Database,
  request: {
    at: Date;
    until: Date;
    limit: number;
    claimId: string;
    signalIds: readonly string[];
    publishedAfter: Date;
  },
): Promise<StoryClaim[]> {
  const { at, claimId, limit, publishedAfter, signalIds, until } = request;
  return database.transaction(async (transaction) => {
    const due = await transaction
      .select({
        id: fundingStories.id,
        domain: fundingStories.domain,
        amounts: fundingStories.amounts,
        firstPublishedAt: fundingStories.firstPublishedAt,
        lastPublishedAt: fundingStories.lastPublishedAt,
        timesAsked: fundingStories.timesAsked,
        attempts: fundingStories.attempts,
      })
      .from(fundingStories)
      .where(
        and(
          lte(fundingStories.nextAskAt, at),
          gt(fundingStories.firstPublishedAt, publishedAfter),
          or(isNull(fundingStories.claimedUntil), lte(fundingStories.claimedUntil, at)),
          sql`exists (
            select 1 from ${selectWatchedBy(signalIds)}
            inner join ${trackedSignals} on ${trackedSignals.id} = watched.signal_id
            where watched.domain = ${fundingStories.domain}
              and ${trackedSignals.enabledSince} <= ${fundingStories.firstPublishedAt}
          )`,
        ),
      )
      .orderBy(asc(fundingStories.nextAskAt), asc(fundingStories.id))
      .limit(limit)
      .for('no key update', { skipLocked: true });
    if (due.length > 0) {
      await transaction
        .update(fundingStories)
        .set({ claimId, claimedUntil: until })
        .where(
          inArray(
            fundingStories.id,
            due.map(({ id }) => id),
          ),
        );
    }
    return due;
  });
}

function isMine({ claimId, storyId }: Place) {
  return and(eq(fundingStories.claimId, claimId), eq(fundingStories.id, storyId));
}

export async function releaseFundingStory(
  database: Pick<Database, 'update'>,
  {
    isNewAttempt = false,
    nextAskAt,
    ...place
  }: Place & { nextAskAt: Date; isNewAttempt?: boolean },
): Promise<void> {
  await database
    .update(fundingStories)
    .set({
      ...{ ...isUnclaimed, nextAskAt },
      ...(isNewAttempt ? { attempts: sql`${fundingStories.attempts} + 1` } : {}),
    })
    .where(isMine(place));
}

async function lockStory(transaction: Transaction, place: Place) {
  const domains = transaction
    .select({ domain: fundingStories.domain })
    .from(fundingStories)
    .where(isMine(place));
  await transaction
    .select({ domain: fundingCompanies.domain })
    .from(fundingCompanies)
    .where(inArray(fundingCompanies.domain, domains))
    .for('no key update');
  const [story] = await transaction
    .select()
    .from(fundingStories)
    .where(isMine(place))
    .for('no key update');
  return story;
}

async function saveRound(
  transaction: Transaction,
  { at, round, story }: { at: Date; round: DatedRound; story: Story },
) {
  const { domain, link } = story;
  const saved = await transaction
    .select()
    .from(fundingRounds)
    .where(eq(fundingRounds.domain, domain));
  const known = saved.map(({ amountDollars: amount, id: roundId, sourceId: id, ...facts }) => ({
    ...{ ...facts, id, amount, roundId },
  }));
  const same = findSameRound(known, round);
  if (same !== undefined) {
    return same.roundId;
  }
  const stories = await transaction
    .select()
    .from(fundingStories)
    .where(and(eq(fundingStories.domain, domain), isNull(fundingStories.roundId)));
  const publishedAt = findFirstNews(stories, story, round.amount);
  const [added] = await transaction
    .insert(fundingRounds)
    .values({
      ...{ domain, sourceId: round.id, round: round.round, amountDollars: round.amount },
      ...{ happenedOn: round.happenedOn, investors: round.investors, link: round.link ?? link },
      ...{ publishedAt, confirmedAt: at },
    })
    .returning({ id: fundingRounds.id });
  return added?.id ?? null;
}

export function saveStoryAnswer(
  database: Database,
  answer: Place & { at: Date; round: DatedRound | null; nextAskAt: Date | null },
): Promise<boolean> {
  const { at, nextAskAt, round } = answer;
  return database.transaction(async (transaction) => {
    const story = await lockStory(transaction, answer);
    if (story === undefined) {
      return false;
    }
    const roundId = round === null ? null : await saveRound(transaction, { at, round, story });
    await transaction
      .update(fundingStories)
      .set({
        ...{ ...isUnclaimed, nextAskAt, roundId },
        timesAsked: story.timesAsked + 1,
        attempts: story.attempts + 1,
      })
      .where(eq(fundingStories.id, story.id));
    return true;
  });
}
