import { sql } from 'drizzle-orm';
import type { SQLWrapper } from 'drizzle-orm';
import type { LeadKey } from '@swift-wing/shared';

export function isOneOf(column: SQLWrapper, ids: readonly string[]) {
  return sql`${column} = any(${sql.param([...ids])}::uuid[])`;
}

export function unnestKeys(keys: readonly LeadKey[]) {
  const kinds = keys.map(({ kind }) => kind);
  const texts = keys.map(({ key }) => key);
  return sql`unnest(${sql.param(kinds)}::person_key_kind[], ${sql.param(texts)}::text[]) as wanted(kind, key)`;
}

export function* splitIntoBatches<Item>(items: readonly Item[], batchSize: number) {
  for (let start = 0; start < items.length; start += batchSize) {
    yield { start, items: items.slice(start, start + batchSize) };
  }
}
