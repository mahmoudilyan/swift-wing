import { z } from 'zod';
import type { CallReader } from './outcomes.ts';

export const pageReaderId = 'firecrawl.web.scrape';

const pageSchema = z.object({
  data: z.object({
    html: z.string(),
    metadata: z.object({ statusCode: z.number().nullish() }).nullish(),
  }),
});
const firstFailure = 400;

export const webPageReader: CallReader<string> = {
  isFree: false,
  missStatuses: [],
  throttleStatuses: [429],
  read: (body) => {
    const { data: page } = pageSchema.safeParse(body);
    if (page === undefined) {
      return { kind: 'unreadable' };
    }
    const { html, metadata } = page.data;
    return (metadata?.statusCode ?? 0) >= firstFailure
      ? { kind: 'not_found' }
      : { kind: 'found', value: html };
  },
};
