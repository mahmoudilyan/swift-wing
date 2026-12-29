import { sql } from 'drizzle-orm';
import { check, pgEnum, pgTable, smallint, text } from 'drizzle-orm/pg-core';
import { instant } from './columns.ts';

export const dataKind = pgEnum('data_kind', ['live', 'sample']);
export const dataSourceProblem = pgEnum('data_source_problem', [
  'balance_empty',
  'daily_cap',
  'token_rejected',
]);
export const dataSource = pgTable(
  'data_source',
  {
    id: smallint().primaryKey().default(1),
    dataKind: dataKind(),
    mode: text({ enum: ['live', 'sample', 'off'] }).notNull(),
    problem: dataSourceProblem(),
    problemAt: instant(),
    seenAt: instant().notNull(),
    answeredAt: instant(),
  },
  (t) => [
    check('data_source_single', sql`${t.id} = 1`),
    check('data_source_problem_at', sql`(${t.problem} is null) = (${t.problemAt} is null)`),
  ],
);
