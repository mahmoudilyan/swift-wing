import { randomUUID } from 'node:crypto';
import { newsPriceMicros, roundsPriceMicros } from '@swift-wing/enrichment';
import type { NewsQuery } from '@swift-wing/enrichment';
import type { FundingEventsRequest, TregOutcome } from '@swift-wing/enrichment/treg';
import type { FundingEvent, NewsArticle } from '@swift-wing/shared';
import { askTreg, readCost, readRetryMs } from './ask-treg-activities.ts';
import type { JobSourceContext } from './job-source-activities.ts';
import { createSourceBudget } from './source-budget.ts';

export type SourceReply<Item> =
  | { status: 'answered'; items: Item[] }
  | { status: 'failed'; retryAfterMs: number; wasPaid: boolean }
  | { status: 'limit_reached' };

const retryAfterMs = 60 * 60_000;

export function createFundingSource({ treg, ...context }: JobSourceContext) {
  const { askSource } = createSourceBudget(context);

  async function ask<Item>(
    question: { source: string; micros: number },
    call: () => Promise<TregOutcome<Item[]>>,
  ): Promise<SourceReply<Item>> {
    const asked = await askSource(question, () => askTreg(call));
    if (asked.status === 'limit_reached') {
      return asked;
    }
    const { answer } = asked;
    switch (answer.kind) {
      case 'found':
        return { status: 'answered', items: answer.value };
      case 'not_found':
        return { status: 'answered', items: [] };
      default:
        return {
          status: 'failed',
          retryAfterMs: readRetryMs(answer, retryAfterMs),
          wasPaid: readCost(answer) !== 0,
        };
    }
  }

  return {
    searchNews: (query: NewsQuery): Promise<SourceReply<NewsArticle>> => {
      const idempotencyKey = randomUUID();
      return ask({ source: 'funding_news', micros: newsPriceMicros }, () =>
        treg.searchFundingNews({ ...query, idempotencyKey }),
      );
    },
    findRounds: (request: FundingEventsRequest): Promise<SourceReply<FundingEvent>> =>
      ask({ source: 'funding_rounds', micros: roundsPriceMicros }, () =>
        treg.findFundingEvents(request),
      ),
  };
}
