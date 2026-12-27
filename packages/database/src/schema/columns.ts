import { sql } from 'drizzle-orm';
import { bigint, timestamp, uuid } from 'drizzle-orm/pg-core';

export const id = () =>
  uuid()
    .primaryKey()
    .default(sql`uuidv7()`);
export const instant = () => timestamp({ withTimezone: true });
export const now = () => instant().notNull().defaultNow();
export const micros = () => bigint({ mode: 'number' });
