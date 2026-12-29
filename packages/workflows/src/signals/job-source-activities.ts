import { randomUUID } from 'node:crypto';
import { readJobPagePrice } from '@swift-wing/enrichment';
import type { JobPostPage, JobPostQuery } from '@swift-wing/enrichment';
import type { TregClient } from '@swift-wing/enrichment/treg';
import type { AreaContext } from '../areas/area-activities.ts';
import { askTreg, readCost, readRetryMs } from './ask-treg-activities.ts';
import { createSourceBudget } from './source-budget.ts';

export type JobSourceContext = Pick<
  AreaContext,
  'database' | 'log' | 'now' | 'signalDailyLimitMicros'
> & { treg: TregClient };

export type NewJobPosts =
  | { status: 'answered'; page: JobPostPage }
  | { status: 'failed'; wasPaid: boolean }
  | { status: 'limit_reached' };

export type SourceKnowledge =
  { status: 'known' | 'unknown' } | { status: 'failed'; retryAfterMs: number };

const retryAfterMs = 60 * 60_000;

export function createJobSource({ treg, ...context }: JobSourceContext) {
  const { askSource } = createSourceBudget(context);

  async function findNewJobPosts(query: JobPostQuery): Promise<NewJobPosts> {
    const idempotencyKey = randomUUID();
    const asked = await askSource(
      { source: 'job_posts', micros: readJobPagePrice(query.limit) },
      () => askTreg(() => treg.findJobPosts({ ...query, idempotencyKey })),
    );
    if (asked.status === 'limit_reached') {
      return asked;
    }
    const { answer } = asked;
    return answer.kind === 'found'
      ? { status: 'answered', page: answer.value }
      : { status: 'failed', wasPaid: readCost(answer) !== 0 };
  }

  async function knowsCompany(domain: string): Promise<SourceKnowledge> {
    const answer = await treg.countJobPosts(domain);
    if (answer.kind !== 'found') {
      return { status: 'failed', retryAfterMs: readRetryMs(answer, retryAfterMs) };
    }
    return { status: answer.value > 0 ? 'known' : 'unknown' };
  }

  return { findNewJobPosts, knowsCompany };
}
