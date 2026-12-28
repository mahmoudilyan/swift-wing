import { asc, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

export function byName(name: AnyPgColumn) {
  return asc(sql`${name} collate "unicode"`);
}
