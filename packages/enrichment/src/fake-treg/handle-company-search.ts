import { createHash } from 'node:crypto';
import { technologies } from '@swift-wing/shared';
import { z } from 'zod';
import { readCompanyPagePrice } from '../company-query.ts';
import type { ProviderAnswer } from './answers.ts';
import type { Parameters } from './endpoints.ts';
import { readLastVisit, sampleStores } from './sample-stores.ts';
import type { SampleStore } from './sample-stores.ts';

const conditionSchema = z.union([
  z.tuple([z.literal('country_iso_code'), z.enum(['in', 'not_in']), z.array(z.string()).min(1)]),
  z.tuple([
    z.literal('last_visited'),
    z.literal('>'),
    z.string().regex(/^\d{4}-\d\d-\d\d 00:00:00 \+00:00$/),
  ]),
]);
type Condition = z.output<typeof conditionSchema>;

const taskSchema = z.strictObject({
  search_terms: z.array(z.string().min(1)).min(1).max(10),
  mode: z.enum(['entry', 'strict_entry']),
  filters: z.union([
    z.tuple([conditionSchema]),
    z.tuple([conditionSchema, z.literal('and'), conditionSchema]),
  ]),
  order_by: z.tuple([z.literal('domain_rank,desc')]),
  limit: z.number().int().min(1).max(10_000),
  offset_token: z.string().min(1).optional(),
});
type Task = z.output<typeof taskSchema>;
type VisitedStore = SampleStore & { rank: number; visitedAt: string };

const slugsByTerm = new Map(
  technologies.flatMap(({ slug, searchTerms }) => searchTerms.map((term) => [term, slug] as const)),
);

function meets(store: VisitedStore, [field, operator, value]: Condition) {
  if (field === 'last_visited') {
    return store.visitedAt > value;
  }
  const isListed = store.sourceCountry !== null && value.includes(store.sourceCountry);
  return operator === 'in' ? isListed : !isListed;
}

function usesTerm({ technologies: used }: SampleStore, term: string) {
  const slug = slugsByTerm.get(term);
  return slug !== undefined && used.includes(slug);
}

function signQuery({ search_terms, mode, filters, limit }: Task) {
  return createHash('sha256')
    .update(JSON.stringify([search_terms, mode, filters, limit]))
    .digest('hex')
    .slice(0, 16);
}

function readOffset(task: Task) {
  const [signature, offset] = task.offset_token?.split('.') ?? [signQuery(task), '0'];
  return signature === signQuery(task) ? Number(offset) : undefined;
}

function toItem(store: VisitedStore) {
  return {
    type: 'domain_technology_item',
    domain: store.domain,
    title: store.title,
    description: null,
    meta_keywords: null,
    domain_rank: store.rank,
    last_visited: store.visitedAt,
    country_iso_code: store.sourceCountry,
    language_code: 'ar',
    content_language_code: 'ar',
    phone_numbers: store.rawPhones.length === 0 ? null : store.rawPhones,
    emails: store.rawEmails.length === 0 ? null : store.rawEmails,
    social_graph_urls: store.links.length === 0 ? null : store.links,
    technologies: null,
  };
}

function wrap(statusCode: number, result: unknown, count: number): ProviderAnswer {
  return {
    status: 200,
    body: {
      status_code: 20_000,
      tasks_error: statusCode === 20_000 ? 0 : 1,
      tasks: [{ status_code: statusCode, result_count: 1, result: [result] }],
    },
    costMicros: statusCode === 20_000 ? readCompanyPagePrice(count) : 0,
    isMiss: false,
  };
}

export function readCompanySearchPrice({ limit }: Parameters) {
  return readCompanyPagePrice(typeof limit === 'number' ? limit : 100);
}

export function answerCompanySearch(parameters: Parameters, now: Date): ProviderAnswer {
  const { data: task } = taskSchema.safeParse(parameters);
  const offset = task && readOffset(task);
  if (task === undefined || offset === undefined) {
    return wrap(40_501, null, 0);
  }
  const conditions = task.filters.flatMap((filter) => (filter === 'and' ? [] : [filter]));
  const found = sampleStores
    .map((store, index) => ({
      ...store,
      rank: 900 - index,
      visitedAt: readLastVisit(index, now),
    }))
    .filter(
      (store) =>
        task.search_terms.every((term) => usesTerm(store, term)) &&
        conditions.every((condition) => meets(store, condition)),
    );
  const items = found.slice(offset, offset + task.limit).map(toItem);
  const result = {
    total_count: found.length,
    items_count: items.length,
    offset,
    offset_token: `${signQuery(task)}.${String(offset + items.length)}`,
    items: items.length === 0 ? null : items,
  };
  return wrap(20_000, result, items.length);
}
