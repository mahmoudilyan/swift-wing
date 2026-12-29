import { foldJobWords } from '@swift-wing/shared';
import type { CareersJob } from '@swift-wing/shared';
import { and, asc, eq, inArray, isNotNull, isNull, lte, or, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { careersPages, careersPosts, trackedSignals } from '../schema/index.ts';
import { seedCompanies, selectWatchedBy } from './seed-companies.ts';
import { selectWatchedCompanies } from './watched-companies.ts';

export type CareersClaim = Pick<
  typeof careersPages.$inferSelect,
  'askedSourceAt' | 'domain' | 'isKnownToSource' | 'url'
>;
type Place = { claimId: string; domain: string };
type Post = typeof careersPosts.$inferSelect;

const dayMs = 24 * 60 * 60 * 1000;
const startLastsMs = 30 * dayMs;
const fewestLost = 3;
const mostNewAtOnce = 3;
const isUnclaimed = { claimId: null, claimedUntil: null };

export function seedCareersPages(
  database: Database,
  request: { at: Date; signalIds: readonly string[] },
): Promise<void> {
  return seedCompanies(database, careersPages, request);
}

export function claimCareersPages(
  database: Database,
  request: { at: Date; until: Date; limit: number; claimId: string; signalIds: readonly string[] },
): Promise<CareersClaim[]> {
  const { at, claimId, limit, signalIds, until } = request;
  return database.transaction(async (transaction) => {
    const due = await transaction
      .select({
        domain: careersPages.domain,
        isKnownToSource: careersPages.isKnownToSource,
        askedSourceAt: careersPages.askedSourceAt,
        url: careersPages.url,
      })
      .from(careersPages)
      .where(
        and(
          lte(careersPages.nextCheckAt, at),
          or(isNull(careersPages.claimedUntil), lte(careersPages.claimedUntil, at)),
          sql`${careersPages.domain} in (select domain from ${selectWatchedBy(signalIds)})`,
        ),
      )
      .orderBy(asc(careersPages.nextCheckAt), asc(careersPages.domain))
      .limit(limit)
      .for('no key update', { skipLocked: true });
    if (due.length > 0) {
      await transaction
        .update(careersPages)
        .set({ claimId, claimedUntil: until })
        .where(
          inArray(
            careersPages.domain,
            due.map(({ domain }) => domain),
          ),
        );
    }
    return due;
  });
}

function isMine({ claimId, domain }: Place) {
  return and(eq(careersPages.claimId, claimId), eq(careersPages.domain, domain));
}

export async function noteSourceKnows(
  database: Pick<Database, 'update'>,
  { at, isKnownToSource, ...place }: Place & { at: Date; isKnownToSource: boolean },
): Promise<void> {
  await database
    .update(careersPages)
    .set({ isKnownToSource, askedSourceAt: at })
    .where(isMine(place));
}

export async function releaseCareersPage(
  database: Pick<Database, 'update'>,
  {
    nextCheckAt,
    lookedAt,
    url,
    ...place
  }: Place & { nextCheckAt: Date; lookedAt?: Date; url?: string | null },
): Promise<void> {
  await database
    .update(careersPages)
    .set({
      ...isUnclaimed,
      nextCheckAt,
      ...(lookedAt === undefined ? {} : { lookedAt }),
      ...(url === undefined ? {} : { url }),
    })
    .where(isMine(place));
}

type Look = Place & { at: Date; url: string; jobs: readonly CareersJob[]; nextCheckAt: Date };

function readTitles(jobs: readonly CareersJob[]) {
  return new Map(
    jobs.flatMap((job) => {
      const titleKey = foldJobWords(job.title);
      return titleKey === '' ? [] : [[titleKey, job] as const];
    }),
  );
}

function isStartingPoint(
  known: readonly Post[],
  titles: ReadonlyMap<string, CareersJob>,
  { at, isMoved, succeededAt }: { at: Date; isMoved: boolean; succeededAt: Date },
) {
  if (at.getTime() - succeededAt.getTime() > startLastsMs) {
    return true;
  }
  const seenLast = known.filter(({ lastSeenAt }) => lastSeenAt >= succeededAt);
  const isAnyLeft = seenLast.some(({ titleKey }) => titles.has(titleKey));
  const mayBeOld = isMoved || seenLast.length > 0;
  return !isAnyLeft && (seenLast.length >= fewestLost || (mayBeOld && titles.size > mostNewAtOnce));
}

async function savePosts(
  transaction: Transaction,
  { at, domain, jobs, url }: Look,
  { succeededAt, url: lastUrl }: Pick<typeof careersPages.$inferSelect, 'succeededAt' | 'url'>,
) {
  const titles = readTitles(jobs);
  if (titles.size === 0) {
    return;
  }
  const known = await transaction
    .select()
    .from(careersPosts)
    .where(eq(careersPosts.domain, domain));
  const isMoved = lastUrl !== url;
  const isStart =
    succeededAt === null || isStartingPoint(known, titles, { at, isMoved, succeededAt });
  await transaction
    .insert(careersPosts)
    .values(
      [...titles].map(([titleKey, { link, title }]) => ({
        ...{ domain, titleKey, title, link },
        ...{ firstSeenAt: at, lastSeenAt: at, notSeenAt: isStart ? null : succeededAt },
      })),
    )
    .onConflictDoUpdate({
      target: [careersPosts.domain, careersPosts.titleKey],
      set: { lastSeenAt: at, link: sql`excluded.link` },
    });
}

export function saveCareersLook(database: Database, look: Look): Promise<boolean> {
  const { at, nextCheckAt, url } = look;
  return database.transaction(async (transaction) => {
    const [page] = await transaction
      .select({ succeededAt: careersPages.succeededAt, url: careersPages.url })
      .from(careersPages)
      .where(isMine(look))
      .for('no key update');
    if (page === undefined) {
      return false;
    }
    await savePosts(transaction, look, page);
    await transaction
      .update(careersPages)
      .set({ ...isUnclaimed, url, lookedAt: at, succeededAt: at, nextCheckAt })
      .where(isMine(look));
    return true;
  });
}

export async function purgeCareersPages(
  database: Database,
  { pagesBefore, postsBefore }: { pagesBefore: Date; postsBefore: Date },
): Promise<void> {
  const isWatching = and(
    eq(trackedSignals.kind, 'job_posted'),
    isNotNull(trackedSignals.enabledSince),
  );
  const watched = sql`select domain from ${selectWatchedCompanies(isWatching)} as watched`;
  await database
    .delete(careersPages)
    .where(
      and(
        lte(careersPages.nextCheckAt, pagesBefore),
        sql`${careersPages.domain} not in (${watched})`,
      ),
    );
  await database.delete(careersPosts).where(lte(careersPosts.lastSeenAt, postsBefore));
}
