import { withoutPublisher } from '@swift-wing/shared';
import type { NewsArticle } from '@swift-wing/shared';
import { z } from 'zod';
import type { NewsQuery } from '../funding-query.ts';
import { cleanText } from './clean-text.ts';
import type { CallReader } from './outcomes.ts';

export const newsSearchId = 'crawl4ai.google.serp.news';

const mostArticles = 50;
const editions: ReadonlySet<string> = new Set(['AE', 'EG', 'LB', 'SA']);
const usualEdition = 'AE';
const english = '(raises OR funding OR "Series A" OR "Series B" OR seed)';
const arabic = '(تمويل OR جولة OR استثمار OR تجمع)';

const rows = z.array(z.unknown());
const pageSchema = z.union([z.object({ data: z.object({ rows }) }), z.object({ rows })]);
const rowSchema = z.object({
  published: z.coerce.date().min(new Date(1)),
  source: z.string().nullish(),
  title: z.string(),
  url: z.url({ protocol: /^https?$/ }),
});

function readArticle(item: unknown): NewsArticle[] {
  const { data: row } = rowSchema.safeParse(item);
  const publisher = cleanText(row?.source);
  const title = withoutPublisher(cleanText(row?.title), publisher);
  return row === undefined || title === ''
    ? []
    : [{ title, publisher, link: row.url, publishedAt: row.published }];
}

export const newsReader: CallReader<NewsArticle[]> = {
  isFree: false,
  missStatuses: [],
  throttleStatuses: [429],
  read: (body) => {
    const { data: page } = pageSchema.safeParse(body);
    if (page === undefined) {
      return { kind: 'unreadable' };
    }
    const found = 'data' in page ? page.data.rows : page.rows;
    return { kind: 'found', value: found.flatMap(readArticle) };
  },
};

function describeNames(names: readonly string[]) {
  const quoted = names
    .map((name) => name.replaceAll('"', ' ').replaceAll(/\s+/g, ' ').trim())
    .filter((name) => name !== '')
    .map((name) => `"${name}"`);
  if (quoted.length === 0) {
    throw new Error('A search for news needs the name of a company.');
  }
  return quoted.length === 1 ? quoted.join('') : `(${quoted.join(' OR ')})`;
}

export function describeNewsSearch({ arabicEdition, days, names }: NewsQuery) {
  const words = arabicEdition === null ? english : arabic;
  const country =
    arabicEdition === null || editions.has(arabicEdition) ? arabicEdition : usualEdition;
  return {
    query: `${describeNames(names)} ${words} when:${String(days)}d`,
    country: (country ?? 'US').toLowerCase(),
    lang: arabicEdition === null ? 'en' : 'ar',
    limit: mostArticles,
  };
}
