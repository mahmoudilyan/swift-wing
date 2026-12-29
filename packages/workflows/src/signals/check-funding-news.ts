import { randomUUID } from 'node:crypto';
import {
  claimFundingCompanies,
  hideRowValues,
  listCheckableSignals,
  releaseFundingCompany,
  saveFundingNews,
  seedFundingCompanies,
} from '@swift-wing/database';
import type { FundingClaim, StoryArticle } from '@swift-wing/database';
import { longestNewsDays } from '@swift-wing/enrichment';
import {
  chooseCompanyNames,
  chooseNewsCountry,
  dayMs,
  isFundingHeadline,
  readDollars,
} from '@swift-wing/shared';
import type { Job } from '../areas/area-activities.ts';
import { createFundingSource } from './funding-source-activities.ts';
import type { JobSourceContext } from './job-source-activities.ts';
import { findNextDay } from './read-job-posts.ts';
import { takeTurns } from './take-turns.ts';

type Search = FundingClaim & { claimId: string };

const claimedAtOnce = 10;
const searchedAtOnce = 5;
const searchingMs = 30_000;
const claimLastsMs = 3 * 60_000;
const searchEveryMs = 7 * dayMs;
const hourMs = 60 * 60_000;

function countDays(searchedAt: Date | null, at: Date) {
  const passed =
    searchedAt === null ? longestNewsDays : (at.getTime() - searchedAt.getTime()) / dayMs;
  return Math.min(longestNewsDays, Math.floor(passed) + 1);
}

export function createCheckFundingNews(context: JobSourceContext): Job {
  const { database, log, now } = context;
  const { searchNews } = createFundingSource(context);
  const inTime = (ms: number) => new Date(now().getTime() + ms);

  async function findArticles({
    countries,
    domain,
    names: listed,
    searchedAt,
  }: Search): Promise<StoryArticle[] | { retryAt: Date }> {
    const names = chooseCompanyNames(domain, listed);
    if (names.length === 0) {
      return [];
    }
    const days = countDays(searchedAt, now());
    const country = chooseNewsCountry(domain, countries);
    const replies = await Promise.all(
      [null, ...(country === null ? [] : [country])].map((arabicEdition) =>
        searchNews({ names, days, arabicEdition }),
      ),
    );
    const earliest = inTime(-days * dayMs);
    const latest = inTime(hourMs);
    const articles: StoryArticle[] = [];
    for (const reply of replies) {
      if (reply.status !== 'answered') {
        const isOver = reply.status === 'limit_reached';
        return { retryAt: isOver ? findNextDay(now()) : inTime(reply.retryAfterMs) };
      }
      articles.push(
        ...reply.items.flatMap(({ link, publishedAt, title }) =>
          publishedAt >= earliest && publishedAt <= latest && isFundingHeadline(title, names)
            ? [{ title, link, publishedAt, amounts: readDollars(title) }]
            : [],
        ),
      );
    }
    return articles;
  }

  async function search(company: Search): Promise<'done' | 'source_failed'> {
    const { claimId, domain } = company;
    try {
      const articles = await findArticles(company);
      if ('retryAt' in articles) {
        await releaseFundingCompany(database, { claimId, domain, nextCheckAt: articles.retryAt });
        return 'source_failed';
      }
      const at = now();
      const nextCheckAt = inTime(searchEveryMs);
      await saveFundingNews(database, { claimId, domain, at, articles, nextCheckAt });
      return 'done';
    } catch (error) {
      log('error', 'The news of a company could not be read', { reason: hideRowValues(error) });
      await releaseFundingCompany(database, { claimId, domain, nextCheckAt: inTime(hourMs) });
      return 'source_failed';
    }
  }

  async function searchBatch(signalIds: readonly string[], endsAt: number) {
    const claimId = randomUUID();
    const at = now();
    const until = inTime(claimLastsMs);
    const claimed = await claimFundingCompanies(database, {
      ...{ at, until, claimId, signalIds, limit: claimedAtOnce },
    });
    const mayGoOn = await takeTurns(
      claimed.map((company) => ({ ...company, claimId })),
      {
        ...{ atOnce: searchedAtOnce, endsAt, work: search },
        giveBack: ({ domain }) =>
          releaseFundingCompany(database, { claimId, domain, nextCheckAt: at }),
      },
    );
    return mayGoOn && claimed.length === claimedAtOnce;
  }

  return async () => {
    const at = now();
    const checkable = await listCheckableSignals(database, { kind: 'funding_raised', at });
    const signalIds = checkable.map(({ signalId }) => signalId);
    if (signalIds.length === 0) {
      return;
    }
    await seedFundingCompanies(database, { at, signalIds });
    const endsAt = Date.now() + searchingMs;
    let mayGoOn = true;
    while (mayGoOn && Date.now() < endsAt) {
      mayGoOn = await searchBatch(signalIds, endsAt);
    }
  };
}
