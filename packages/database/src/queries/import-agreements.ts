import { leadKeys, readAgreementAnswer } from '@swift-wing/shared';
import type { LeadField, LeadKey } from '@swift-wing/shared';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import type { Transaction } from '../create-database.ts';
import { sheetRows } from '../schema/index.ts';
import type { ImportRow } from './choose-import-rows.ts';
import { isOneOf, splitIntoBatches } from './id-lists.ts';
import { readFieldKeys } from './list-columns.ts';
import type { ListColumn } from './list-columns.ts';
import { readClearDay, readLeadValues } from './read-lead-values.ts';

const batchSize = 500;

export type KnownLead = {
  rowId: string;
  keys: LeadKey[];
  storedDay: string | null;
  lastDay: string | null;
};

export type KnownLine = { row: ImportRow; lead: KnownLead };
type Fields = readonly (LeadField | null)[];
type Agreement = { day: string; answer: string };
type AgreementUpdate = Agreement & { lineNumber: number; lead: KnownLead };

export async function listKnownLeads(
  transaction: Transaction,
  sheetId: string,
  columns: readonly ListColumn[],
): Promise<KnownLead[]> {
  const fieldKeys = readFieldKeys(columns);
  const dayKey = String(fieldKeys.get('agreed_to_ads_on'));
  const rows = await transaction
    .select({
      rowId: sheetRows.id,
      values: sheetRows.values,
      deletedOn: sheetRows.deletedAgreementOn,
    })
    .from(sheetRows)
    .where(and(eq(sheetRows.sheetId, sheetId), isNull(sheetRows.deletedAt)));
  return rows.map(({ deletedOn, rowId, values }) => {
    const lead = readLeadValues(values, fieldKeys);
    const days = [lead.agreed_to_ads_on, deletedOn].filter((day) => day !== null);
    return {
      rowId,
      keys: leadKeys(lead),
      storedDay: values[dayKey] ?? null,
      lastDay: days.toSorted().at(-1) ?? null,
    };
  });
}

function readAgreement({ cells }: ImportRow, fields: Fields): Agreement | undefined {
  const day = readClearDay(cells[fields.indexOf('agreed_to_ads_on')] ?? '');
  const answer = readAgreementAnswer(cells[fields.indexOf('ads_agreement')] ?? '');
  return day === null || answer === null ? undefined : { day, answer };
}

export function countAgreements(rows: readonly ImportRow[], fields: Fields) {
  return rows.filter((row) => readAgreement(row, fields) !== undefined).length;
}

function chooseUpdates(lines: readonly KnownLine[], fields: Fields) {
  const updates = new Map<string, AgreementUpdate>();
  for (const { lead, row } of lines) {
    const agreement = readAgreement(row, fields);
    const lastDay = updates.get(lead.rowId)?.day ?? lead.lastDay;
    if (agreement !== undefined && (lastDay === null || lastDay < agreement.day)) {
      updates.set(lead.rowId, { ...agreement, lead, lineNumber: row.lineNumber });
    }
  }
  return [...updates.values()].toSorted((left, right) =>
    left.lead.rowId < right.lead.rowId ? -1 : 1,
  );
}

async function lockUnchanged(
  transaction: Transaction,
  updates: readonly AgreementUpdate[],
  dayKey: string,
) {
  const rowIds = updates.map(({ lead }) => lead.rowId);
  const locked = await transaction
    .select({
      rowId: sheetRows.id,
      storedDay: sql`${sheetRows.values} ->> ${dayKey}::text`.mapWith(String),
      deletedOn: sheetRows.deletedAgreementOn,
    })
    .from(sheetRows)
    .where(and(isOneOf(sheetRows.id, rowIds), isNull(sheetRows.deletedAt)))
    .orderBy(asc(sheetRows.id))
    .for('no key update');
  const rows = new Map(locked.map((row) => [row.rowId, row]));
  return updates.filter(({ day, lead }) => {
    const row = rows.get(lead.rowId);
    return row?.storedDay === lead.storedDay && (row.deletedOn === null || row.deletedOn < day);
  });
}

async function saveUpdates(
  transaction: Transaction,
  updates: readonly AgreementUpdate[],
  keys: { day: string; answer: string },
) {
  const rowIds = updates.map(({ lead }) => lead.rowId);
  const days = updates.map(({ day }) => day);
  const answers = updates.map(({ answer }) => answer);
  await transaction
    .update(sheetRows)
    .set({
      values: sql`${sheetRows.values} || jsonb_build_object(
        ${keys.day}::text, changed.new_day, ${keys.answer}::text, changed.new_answer)`,
      updatedAt: sql`clock_timestamp()`,
    })
    .from(
      sql`unnest(${sql.param(rowIds)}::uuid[], ${sql.param(days)}::text[], ${sql.param(answers)}::text[])
        as changed(row_id, new_day, new_answer)`,
    )
    .where(eq(sheetRows.id, sql`changed.row_id`));
}

export async function updateAgreements(
  transaction: Transaction,
  lines: readonly KnownLine[],
  { columns, fields }: { columns: readonly ListColumn[]; fields: Fields },
): Promise<Set<number>> {
  const day = columns[fields.indexOf('agreed_to_ads_on')];
  const answer = columns[fields.indexOf('ads_agreement')];
  const updatedLines = new Set<number>();
  if (day === undefined || answer === undefined) {
    return updatedLines;
  }
  const keys = { day: String(day.key), answer: String(answer.key) };
  for (const { items } of splitIntoBatches(chooseUpdates(lines, fields), batchSize)) {
    const unchanged = await lockUnchanged(transaction, items, keys.day);
    await saveUpdates(transaction, unchanged, keys);
    for (const { lineNumber } of unchanged) {
      updatedLines.add(lineNumber);
    }
  }
  return updatedLines;
}
