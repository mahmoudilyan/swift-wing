import { findStory } from '@swift-wing/shared';
import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lte,
  min,
  or,
  sql,
  sum,
} from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import {
  fundingCompanies,
  fundingRounds,
  fundingStories,
  leads,
  sheets,
  trackedSignals,
} from '../schema/index.ts';
import { isOneOf } from './id-lists.ts';
import { seedCompanies, selectWatchedBy } from './seed-companies.ts';
import { selectWatchedCompanies } from './watched-companies.ts';

export type FundingClaim = {
  domain: string;
  searchedAt: Date | null;
  names: string[];
  countries: string[];
};
export type StoryArticle = { title: string; link: string; publishedAt: Date; amounts: number[] };
type Place = { claimId: string; domain: string };
type Story = Pick<
  typeof fundingStories.$inferSelect,
  'amounts' | 'firstPublishedAt' | 'id' | 'lastPublishedAt'
>;

const isUnclaimed = { claimId: null, claimedUntil: null };

export function seedFundingCompanies(
  database: Database,
  request: { at: Date; signalIds: readonly string[] },
): Promise<void> {
  return seedCompanies(database, fundingCompanies, request);
}

async function createWordReader(
  transaction: Transaction,
  {
    domains,
    signalIds,
    word,
  }: {
    domains: readonly string[];
    signalIds: readonly string[];
    word: typeof leads.company | typeof leads.country;
  },
) {
  const lists = transaction
    .select({ id: sheets.id })
    .from(sheets)
    .innerJoin(trackedSignals, eq(trackedSignals.workspaceId, sheets.workspaceId))
    .where(and(isOneOf(trackedSignals.id, signalIds), isNull(sheets.deletedAt)));
  const uses = count();
  const used = transaction
    .select({
      domain: leads.companyDomain,
      word: sql<string>`${word}`.as('word'),
      uses: uses.as('uses'),
      place:
        sql<number>`row_number() over (partition by ${leads.workspaceId}, ${leads.companyDomain} order by ${uses} desc, ${word})`.as(
          'place',
        ),
    })
    .from(leads)
    .where(
      and(
        inArray(leads.sheetId, lists),
        inArray(leads.companyDomain, [...domains]),
        sql`trim(${word}) <> ''`,
      ),
    )
    .groupBy(leads.workspaceId, leads.companyDomain, word)
    .as('used');
  const rows = await transaction
    .select({ domain: used.domain, word: used.word })
    .from(used)
    .groupBy(used.domain, used.word)
    .orderBy(asc(min(used.place)), desc(count()), desc(sum(used.uses)), asc(used.word));
  return (domain: string) => rows.flatMap((row) => (row.domain === domain ? [row.word] : []));
}

export function claimFundingCompanies(
  database: Database,
  request: { at: Date; until: Date; limit: number; claimId: string; signalIds: readonly string[] },
): Promise<FundingClaim[]> {
  const { at, claimId, limit, signalIds, until } = request;
  return database.transaction(async (transaction) => {
    const due = await transaction
      .select({ domain: fundingCompanies.domain, searchedAt: fundingCompanies.searchedAt })
      .from(fundingCompanies)
      .where(
        and(
          lte(fundingCompanies.nextCheckAt, at),
          or(isNull(fundingCompanies.claimedUntil), lte(fundingCompanies.claimedUntil, at)),
          sql`${fundingCompanies.domain} in (select domain from ${selectWatchedBy(signalIds)})`,
        ),
      )
      .orderBy(asc(fundingCompanies.nextCheckAt), asc(fundingCompanies.domain))
      .limit(limit)
      .for('no key update', { skipLocked: true });
    if (due.length === 0) {
      return [];
    }
    const domains = due.map(({ domain }) => domain);
    await transaction
      .update(fundingCompanies)
      .set({ claimId, claimedUntil: until })
      .where(inArray(fundingCompanies.domain, domains));
    const listNames = await createWordReader(transaction, {
      ...{ domains, signalIds, word: leads.company },
    });
    const listCountries = await createWordReader(transaction, {
      ...{ domains, signalIds, word: leads.country },
    });
    return due.map((company) => ({
      ...company,
      names: listNames(company.domain),
      countries: listCountries(company.domain),
    }));
  });
}

function isMine({ claimId, domain }: Place) {
  return and(eq(fundingCompanies.claimId, claimId), eq(fundingCompanies.domain, domain));
}

export async function releaseFundingCompany(
  database: Pick<Database, 'update'>,
  { nextCheckAt, ...place }: Place & { nextCheckAt: Date },
): Promise<void> {
  await database
    .update(fundingCompanies)
    .set({ ...isUnclaimed, nextCheckAt })
    .where(isMine(place));
}

function extendStory(story: Story, { amounts, publishedAt }: StoryArticle): Story {
  const { firstPublishedAt, id, lastPublishedAt } = story;
  return {
    id,
    firstPublishedAt: publishedAt < firstPublishedAt ? publishedAt : firstPublishedAt,
    lastPublishedAt: publishedAt > lastPublishedAt ? publishedAt : lastPublishedAt,
    amounts: [...new Set([...story.amounts, ...amounts])],
  };
}

async function saveArticle(
  transaction: Transaction,
  { article, known, ...place }: { article: StoryArticle; known: Story[]; domain: string; at: Date },
): Promise<Story[]> {
  const story = findStory(known, article);
  if (story !== undefined) {
    const { id, ...facts } = extendStory(story, article);
    await transaction.update(fundingStories).set(facts).where(eq(fundingStories.id, id));
    return known.map((other) => (other.id === id ? { id, ...facts } : other));
  }
  const { amounts, link, publishedAt, title } = article;
  const added = await transaction
    .insert(fundingStories)
    .values({
      ...{ domain: place.domain, nextAskAt: place.at, title, link, amounts },
      ...{ firstPublishedAt: publishedAt, lastPublishedAt: publishedAt },
    })
    .returning();
  return [...known, ...added];
}

export function saveFundingNews(
  database: Database,
  news: Place & { at: Date; nextCheckAt: Date; articles: readonly StoryArticle[] },
): Promise<boolean> {
  const { articles, at, domain, nextCheckAt } = news;
  return database.transaction(async (transaction) => {
    const claimed = await transaction
      .update(fundingCompanies)
      .set({ ...isUnclaimed, searchedAt: at, nextCheckAt })
      .where(isMine(news))
      .returning({ domain: fundingCompanies.domain });
    if (claimed.length === 0) {
      return false;
    }
    let known: Story[] = await transaction
      .select()
      .from(fundingStories)
      .where(eq(fundingStories.domain, domain));
    const oldestFirst = articles.toSorted(
      (left, right) => left.publishedAt.getTime() - right.publishedAt.getTime(),
    );
    for (const article of oldestFirst) {
      known = await saveArticle(transaction, { article, known, domain, at });
    }
    return true;
  });
}

export async function purgeFunding(
  database: Database,
  { companiesBefore, newsBefore }: { companiesBefore: Date; newsBefore: Date },
): Promise<void> {
  const isWatching = and(
    eq(trackedSignals.kind, 'funding_raised'),
    isNotNull(trackedSignals.enabledSince),
  );
  const watched = sql`select domain from ${selectWatchedCompanies(isWatching)} as watched`;
  await database
    .delete(fundingCompanies)
    .where(
      and(
        lte(fundingCompanies.nextCheckAt, companiesBefore),
        sql`${fundingCompanies.domain} not in (${watched})`,
      ),
    );
  await database.delete(fundingStories).where(lte(fundingStories.lastPublishedAt, newsBefore));
  await database.delete(fundingRounds).where(lte(fundingRounds.confirmedAt, newsBefore));
}
