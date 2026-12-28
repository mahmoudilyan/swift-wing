import { z } from 'zod';
import { crawl4aiPeopleEmailFind } from './crawl4ai-people-email-find.ts';
import { judgeTitle } from './judge-title.ts';
import { readWith } from './lookup-adapter.ts';
import type { LookupAdapter } from './lookup-adapter.ts';

const answerSchema = z.object({
  data: z.object({ name: z.string().nullish(), title: z.string().nullish() }),
});

export const crawl4aiPeopleEnrich = {
  endpointId: 'crawl4ai.people.enrich',
  method: 'GET',
  missStatuses: [404],
  throttleStatuses: [],
  toRequest: crawl4aiPeopleEmailFind.toRequest,
  readAnswer: (body, inputs) =>
    readWith(answerSchema, body, ({ data }) => judgeTitle(data, inputs)),
} as const satisfies LookupAdapter;
