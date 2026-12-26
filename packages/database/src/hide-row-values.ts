import { DrizzleQueryError } from 'drizzle-orm';
import { DatabaseError } from 'pg';

export function hideRowValues(error: unknown) {
  const source = error instanceof DrizzleQueryError ? error.cause : error;
  if (source instanceof DatabaseError) {
    const { code, column, constraint, table } = source;
    return { message: 'Postgres refused a query', code, column, constraint, table };
  }
  return source;
}
