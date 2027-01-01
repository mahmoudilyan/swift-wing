import { findOutputField } from '@swift-wing/shared';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Transaction } from '../create-database.ts';
import {
  attempts,
  lookups,
  runs,
  sheetColumns,
  sheetRows,
  sheets,
  waterfallVersions,
} from '../schema/index.ts';
import { findContactKind, markFoundContacts } from './found-contacts.ts';

type Answer = {
  workspaceId: string;
  runId: string;
  rowId: string;
  value: string;
  endpointId: string;
};
type AttemptKey = Omit<Answer, 'endpointId' | 'value'> & { pass: number; position: number };

export async function rememberAnswer(
  transaction: Transaction,
  { workspaceId, runId, rowId, value, endpointId }: Answer,
): Promise<void> {
  const [asked] = await transaction
    .select({
      output: waterfallVersions.output,
      country: sql<string | null>`${sheetRows.values} ->> ${sheetColumns.key}::text`,
    })
    .from(runs)
    .innerJoin(sheets, eq(sheets.id, runs.sheetId))
    .innerJoin(waterfallVersions, eq(waterfallVersions.id, runs.versionId))
    .leftJoin(sheetRows, and(eq(sheetRows.id, rowId), eq(sheetRows.sheetId, runs.sheetId)))
    .leftJoin(
      sheetColumns,
      and(
        eq(sheetColumns.sheetId, runs.sheetId),
        eq(sheetColumns.field, 'country'),
        isNull(sheetColumns.deletedAt),
      ),
    )
    .where(and(eq(runs.id, runId), eq(sheets.workspaceId, workspaceId)));
  if (asked === undefined) {
    return;
  }
  const { country, output } = asked;
  const kind = findContactKind(findOutputField(output));
  if (kind !== undefined) {
    const contact = { kind, value, country, source: endpointId };
    await markFoundContacts(transaction, workspaceId, [contact]);
  }
}

export async function rememberAttempt(
  transaction: Transaction,
  { workspaceId, runId, rowId, pass, position }: AttemptKey,
): Promise<void> {
  const [answer] = await transaction
    .select({ value: lookups.value, endpointId: lookups.endpointId })
    .from(attempts)
    .innerJoin(lookups, eq(lookups.id, attempts.lookupId))
    .where(
      and(
        eq(attempts.runId, runId),
        eq(attempts.rowId, rowId),
        eq(attempts.pass, pass),
        eq(attempts.position, position),
        eq(attempts.outcome, 'accepted'),
      ),
    );
  if (typeof answer?.value === 'string') {
    const { endpointId, value } = answer;
    await rememberAnswer(transaction, { workspaceId, runId, rowId, value, endpointId });
  }
}
