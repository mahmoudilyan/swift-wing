import { createLeadKeyIndex, leadKeys, readAgreementAnswer } from '@swift-wing/shared';
import type { LeadField, LeadKey } from '@swift-wing/shared';
import { and, asc, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import type { Transaction } from '../create-database.ts';
import { sheetRows } from '../schema/index.ts';
import type { ImportRow, PersonLines } from './choose-import-rows.ts';
import { isOneOf, splitIntoBatches } from './id-lists.ts';
import { readFieldKeys } from './list-columns.ts';
import type { ListColumn } from './list-columns.ts';
import { readClearDay, readLeadValues } from './read-lead-values.ts';

const batchSize = 500;

export type KnownLead = {
  rowId: string;
  keys: LeadKey[];
  storedDay: string | null;
  hasDate: boolean;
  lastDay: string | null;
};

export type KnownLines = { lead: KnownLead; lines: readonly ImportRow[] };
export type DeletedDays = (keys: readonly LeadKey[]) => string | null;
type Fields = readonly (LeadField | null)[];
type Agreement = { day: string; answer: string };
type Decision = {
  agreement: Agreement | undefined;
  line: ImportRow | undefined;
  problem: 'refused' | 'unanswered' | undefined;
};
type NewPerson = Decision & { cells: readonly string[]; deletedOn: string | null };
type AgreementUpdate = Agreement & { lineNumber: number; lead: KnownLead };

function findLatest(days: readonly (string | null)[]) {
  return (
    days
      .filter((day) => day !== null)
      .toSorted()
      .at(-1) ?? null
  );
}

export async function readDeletedDays(
  transaction: Transaction,
  sheetId: string,
  columns: readonly ListColumn[],
): Promise<DeletedDays> {
  const fieldKeys = readFieldKeys(columns);
  const rows = await transaction
    .select({ values: sheetRows.values, day: sheetRows.deletedAgreementOn })
    .from(sheetRows)
    .where(
      and(
        eq(sheetRows.sheetId, sheetId),
        isNotNull(sheetRows.deletedAt),
        isNotNull(sheetRows.deletedAgreementOn),
      ),
    )
    .orderBy(desc(sheetRows.deletedAgreementOn));
  const index = createLeadKeyIndex<{ day: string | null }>();
  for (const { day, values } of rows) {
    index.add({ day }, leadKeys(readLeadValues(values, fieldKeys)));
  }
  return (keys) =>
    findLatest(
      [...index.findByStrongKey(keys), index.find(keys)].map((found) => found?.day ?? null),
    );
}

export async function listKnownLeads(
  transaction: Transaction,
  sheetId: string,
  { columns, findDeletedDay }: { columns: readonly ListColumn[]; findDeletedDay: DeletedDays },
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
    const keys = leadKeys(lead);
    return {
      rowId,
      keys,
      storedDay: values[dayKey] ?? null,
      hasDate: lead.agreed_to_ads_on !== null,
      lastDay: findLatest([lead.agreed_to_ads_on, deletedOn, findDeletedDay(keys)]),
    };
  });
}

function readAgreement({ cells }: ImportRow, fields: Fields): Agreement | undefined {
  const day = readClearDay(cells[fields.indexOf('agreed_to_ads_on')] ?? '');
  const answer = readAgreementAnswer(cells[fields.indexOf('ads_agreement')] ?? '');
  return day === null || answer === null ? undefined : { day, answer };
}

function decideAgreement(lines: readonly ImportRow[], fields: Fields): Decision {
  const refused = lines.find(({ dateProblem }) => dateProblem === 'refused');
  if (refused !== undefined) {
    return { agreement: undefined, line: refused, problem: 'refused' };
  }
  let latest: { agreement: Agreement; line: ImportRow } | undefined;
  for (const line of lines) {
    const agreement = readAgreement(line, fields);
    if (agreement !== undefined && (latest === undefined || latest.agreement.day < agreement.day)) {
      latest = { agreement, line };
    }
  }
  const isUnanswered = lines.some(({ dateProblem }) => dateProblem === 'unanswered');
  return latest === undefined
    ? { agreement: undefined, line: undefined, problem: isUnanswered ? 'unanswered' : undefined }
    : { ...latest, problem: undefined };
}

function useAgreement(
  cells: readonly string[],
  fields: Fields,
  { day, answer }: Record<keyof Agreement, string>,
) {
  return cells.map((cell, index) => {
    if (fields[index] === 'agreed_to_ads_on') {
      return day;
    }
    return fields[index] === 'ads_agreement' ? answer : cell;
  });
}

export function prepareNewPeople(
  people: readonly PersonLines[],
  { fields, findDeletedDay }: { fields: Fields; findDeletedDay: DeletedDays },
): NewPerson[] {
  return people.map(({ keys, lines, row }) => {
    const decision = decideAgreement(lines, fields);
    const deletedOn = findDeletedDay(keys);
    const { agreement, line, problem } = decision;
    if (agreement !== undefined && (deletedOn === null || deletedOn < agreement.day)) {
      return { ...decision, deletedOn, cells: useAgreement(row.cells, fields, agreement) };
    }
    const answer =
      problem === 'refused' ? (line?.cells[fields.indexOf('ads_agreement')] ?? '') : '';
    const isEmptied = agreement !== undefined || problem === 'refused';
    return {
      ...{ agreement: undefined, line, problem, deletedOn },
      cells: isEmptied ? useAgreement(row.cells, fields, { day: '', answer }) : row.cells,
    };
  });
}

function chooseUpdates(people: readonly KnownLines[], fields: Fields) {
  return people
    .flatMap(({ lead, lines }): AgreementUpdate[] => {
      const { agreement, line } = decideAgreement(lines, fields);
      const isNewer =
        agreement !== undefined && (lead.lastDay === null || lead.lastDay < agreement.day);
      return isNewer && line !== undefined
        ? [{ ...agreement, lead, lineNumber: line.lineNumber }]
        : [];
    })
    .toSorted((left, right) => (left.lead.rowId < right.lead.rowId ? -1 : 1));
}

export function countDateProblems(
  { accepted, known }: { accepted: readonly PersonLines[]; known: readonly KnownLines[] },
  fields: Fields,
) {
  const people = [
    ...accepted.map(({ lines }) => ({ lines, hasDate: false })),
    ...known.map(({ lead, lines }) => ({ lines, hasDate: lead.hasDate })),
  ];
  const problems = people.map(({ lines }) => decideAgreement(lines, fields).problem);
  const refused = people.filter((_, index) => problems[index] === 'refused');
  const keptDateCount = refused.filter(({ hasDate }) => hasDate).length;
  const unread = people.flatMap(({ lines }) =>
    lines.filter(({ dateProblem }) => dateProblem === 'unread'),
  );
  return {
    unreadDateCount: unread.length,
    unansweredCount: problems.filter((problem) => problem === 'unanswered').length,
    refusedCount: refused.length - keptDateCount,
    keptDateCount,
  };
}

export async function keepDeletedDays(
  transaction: Transaction,
  rowIds: readonly string[],
  people: readonly NewPerson[],
) {
  const kept = people.flatMap(({ deletedOn }, index) => {
    const rowId = rowIds[index];
    return deletedOn === null || rowId === undefined ? [] : [{ rowId, deletedOn }];
  });
  for (const { items } of splitIntoBatches(kept, batchSize)) {
    await transaction
      .update(sheetRows)
      .set({ deletedAgreementOn: sql`changed.deleted_on` })
      .from(
        sql`unnest(${sql.param(items.map(({ rowId }) => rowId))}::uuid[],
          ${sql.param(items.map(({ deletedOn }) => deletedOn))}::date[]) as changed(row_id, deleted_on)`,
      )
      .where(eq(sheetRows.id, sql`changed.row_id`));
  }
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
  people: readonly KnownLines[],
  { columns, fields }: { columns: readonly ListColumn[]; fields: Fields },
): Promise<Set<number>> {
  const day = columns[fields.indexOf('agreed_to_ads_on')];
  const answer = columns[fields.indexOf('ads_agreement')];
  const updatedLines = new Set<number>();
  if (day === undefined || answer === undefined) {
    return updatedLines;
  }
  const keys = { day: String(day.key), answer: String(answer.key) };
  for (const { items } of splitIntoBatches(chooseUpdates(people, fields), batchSize)) {
    const unchanged = await lockUnchanged(transaction, items, keys.day);
    await saveUpdates(transaction, unchanged, keys);
    for (const { lineNumber } of unchanged) {
      updatedLines.add(lineNumber);
    }
  }
  return updatedLines;
}
