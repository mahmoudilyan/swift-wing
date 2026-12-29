import type { SitePace } from '@swift-wing/shared';
import { and, eq, isNull, lt, or, sql } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { siteNetworks } from '../schema/index.ts';

export type SitePaceOptions = { storeMs: number };

const minuteMs = 60_000;
const firstPauseMs = 3 * minuteMs;
const longestPauseMs = 60 * minuteMs;
const goodAnswersToForget = 20;
const refusalsOfNetwork = 3;

const fromNow = (ms: number) => sql`clock_timestamp() + ${`${String(ms)} milliseconds`}::interval`;
const msUntil = (at: typeof siteNetworks.nextVisitAt | typeof siteNetworks.pausedUntil) =>
  sql`greatest(0, ceil(extract(epoch from ${at} - clock_timestamp()) * 1000))`.mapWith(Number);
const isNotPaused = sql`coalesce(${siteNetworks.pausedUntil}, '-infinity') <= clock_timestamp()`;

export function createSitePace(database: Database, { storeMs }: SitePaceOptions): SitePace {
  return {
    async claim(network) {
      const nextVisitAt = fromNow(storeMs);
      const { rowCount } = await database
        .insert(siteNetworks)
        .values({ network, nextVisitAt })
        .onConflictDoUpdate({
          target: siteNetworks.network,
          set: { nextVisitAt },
          setWhere: sql`${siteNetworks.nextVisitAt} <= clock_timestamp() and ${isNotPaused}`,
        });
      if (rowCount === 1) {
        return { isMine: true };
      }
      const [found] = await database
        .select({
          nextMs: msUntil(siteNetworks.nextVisitAt),
          pausedMs: msUntil(siteNetworks.pausedUntil),
        })
        .from(siteNetworks)
        .where(eq(siteNetworks.network, network));
      const { nextMs = 0, pausedMs = 0 } = found ?? {};
      return { isMine: false, waitMs: Math.max(nextMs, pausedMs), isPaused: pausedMs > 0 };
    },

    async noteAnswer(network) {
      const goodCount = sql`${siteNetworks.goodCount} + 1`;
      await database
        .update(siteNetworks)
        .set({
          goodCount,
          refusalCount: 0,
          pauseCount: sql`case when ${goodCount} >= ${goodAnswersToForget} then 0 else ${siteNetworks.pauseCount} end`,
        })
        .where(and(eq(siteNetworks.network, network), isNotPaused));
    },

    async noteRefusal(network) {
      const [after] = await database
        .update(siteNetworks)
        .set({ refusalCount: sql`${siteNetworks.refusalCount} + 1` })
        .where(eq(siteNetworks.network, network))
        .returning({
          goodCount: siteNetworks.goodCount,
          pauseCount: siteNetworks.pauseCount,
          refusalCount: siteNetworks.refusalCount,
        });
      const { goodCount = 0, pauseCount = 0, refusalCount = 0 } = after ?? {};
      const isStillClosed = pauseCount > 0 && goodCount === 0;
      return { isWholeNetwork: isStillClosed || refusalCount >= refusalsOfNetwork };
    },

    notePause(network, retryAfterMs) {
      return database.transaction(async (transaction) => {
        await transaction
          .insert(siteNetworks)
          .values({ network, nextVisitAt: fromNow(storeMs) })
          .onConflictDoNothing();
        const [before] = await transaction
          .select({
            pausedMs: msUntil(siteNetworks.pausedUntil),
            pauseCount: siteNetworks.pauseCount,
            goodCount: siteNetworks.goodCount,
          })
          .from(siteNetworks)
          .where(eq(siteNetworks.network, network))
          .for('update');
        const { goodCount = 0, pauseCount = 0, pausedMs = 0 } = before ?? {};
        const isPausedAlready = pausedMs > 0;
        const ownPauseMs = isPausedAlready ? 0 : firstPauseMs * 2 ** Math.min(pauseCount, 10);
        const askedMs = Math.max(storeMs, retryAfterMs ?? ownPauseMs);
        const waitMs = Math.max(pausedMs, Math.min(longestPauseMs, askedMs));
        await transaction
          .update(siteNetworks)
          .set({
            pausedUntil: fromNow(waitMs),
            pauseCount: isPausedAlready ? pauseCount : pauseCount + 1,
            goodCount: 0,
            refusalCount: 0,
          })
          .where(eq(siteNetworks.network, network));
        return { waitMs, hasAnsweredOthers: goodCount > 0 };
      });
    },
  };
}

export async function purgeSiteNetworks(
  database: Database,
  { before }: { before: Date },
): Promise<void> {
  await database
    .delete(siteNetworks)
    .where(
      and(
        lt(siteNetworks.nextVisitAt, before),
        or(isNull(siteNetworks.pausedUntil), lt(siteNetworks.pausedUntil, before)),
      ),
    );
}
