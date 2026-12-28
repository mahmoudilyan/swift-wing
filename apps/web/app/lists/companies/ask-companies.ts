import { companyPreviewSchema, errorSchema } from '@swift-wing/shared';
import type { CompanyPreview, CompanyQuery } from '@swift-wing/shared';
import { z } from 'zod';
import type { CompanyMatch } from './describe-companies.ts';

export type CompanyQuestion = Pick<
  CompanyQuery,
  'countries' | 'match' | 'seenWithinDays' | 'technologies'
>;
export type CompanyAnswer = { match: CompanyMatch } | { problem: string | null };

const answerSchema = z.union([z.object({ value: companyPreviewSchema }), errorSchema]);
const shownProblems = ['search_not_set_up', 'too_many_searches'];

async function send(parameters: Record<string, string>, init: RequestInit) {
  const search = new URLSearchParams({ source: 'companies', ...parameters }).toString();
  const response = await fetch(`/lists/new/preview?${search}`, init);
  const answer: unknown = await response.json();
  return answerSchema.parse(answer);
}

function readPreview(preview: CompanyPreview): CompanyAnswer {
  return preview.status === 'done' ? { match: preview } : { problem: null };
}

export async function askCompanies(
  question: CompanyQuestion,
  signal: AbortSignal,
): Promise<CompanyAnswer> {
  let answer = await send(
    {},
    {
      method: 'POST',
      body: JSON.stringify({
        query: { ...question, without: [], contact: 'any', includeUnknownCountry: true },
      }),
      headers: { 'content-type': 'application/json' },
      signal,
    },
  );
  while ('value' in answer && answer.value.status === 'counting') {
    answer = await send({ search: answer.value.id }, { signal });
  }
  if ('value' in answer) {
    return readPreview(answer.value);
  }
  return { problem: shownProblems.includes(answer.code ?? '') ? answer.error : null };
}
