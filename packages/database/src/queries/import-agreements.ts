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
  agreedOn: string | null;
  lastDay: string | null;
};

export type KnownLines = { lead: KnownLead; lines: readonly ImportRow[] };
export type DeletedDays = (keys: readonly LeadKey[]) => string | null;
type Fields = readonly (LeadField | null)[];
type Agreement = { day: string; answer: string };
type ClearNo = { line: ImportRow; on: string | null };
type Decision = {
  agreement: Agreement | undefined;
  line: ImportRow | undefined;
  problem: 'refused' | 'unanswered' | undefined;
  withdrawal?: ClearNo | undefined;
};
type NewPerson = Decision & { cells: readonly string[]; deletedOn: string | null };
type Change = { lead: KnownLead; lineNumber: number; day: string; answer: string | null };
export type ChangedLines = Record<'taken' | 'updated', ReadonlySet<number>>;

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
      agreedOn: lead.agreed_to_ads_on,
      lastDay: findLatest([lead.agreed_to_ads_on, deletedOn, findDeletedDay(keys)]),
    };
  });
}

function readAgreement({ cells }: ImportRow, fields: Fields): Agreement | undefined {
  const day = readClearDay(cells[fields.indexOf('agreed_to_ads_on')] ?? '');
  const answer = readAgreementAnswer(cells[fields.indexOf('ads_agreement')] ?? '');
  return day === null || answer === null ? undefined : { day, answer };
}

function findLatestAgreement(lines: readonly ImportRow[], fields: Fields) {
  let latest: { agreement: Agreement; line: ImportRow } | undefined;
  for (const line of lines) {
    const agreement = readAgreement(line, fields);
    if (agreement !== undefined && (latest === undefined || latest.agreement.day < agreement.day)) {
      latest = { agreement, line };
    }
  }
  return latest;
}

function findClearNo(lines: readonly ImportRow[]): ClearNo | undefined {
  const noes = lines.flatMap((line) =>
    line.withdrawal === undefined ? [] : [{ line, on: line.withdrawal.on }],
  );
  const latest = findLatest(noes.map(({ on }) => on));
  return noes.find(({ on }) => on === null) ?? noes.find(({ on }) => on === latest);
}

function isAfter(latest: { agreement: Agreement } | undefined, no: ClearNo | undefined) {
  const withdrawnOn = no?.on ?? null;
  return latest !== undefined && withdrawnOn !== null && withdrawnOn < latest.agreement.day;
}

function decideAgreement(lines: readonly ImportRow[], fields: Fields): Decision {
  const latest = findLatestAgreement(lines, fields);
  const no = findClearNo(lines);
  const hasAgreedAgain = isAfter(latest, no);
  const withdrawal = hasAgreedAgain ? undefined : no;
  const refused = lines.find(
    (line) => line.dateProblem === 'refused' && !(hasAgreedAgain && line.withdrawal !== undefined),
  );
  if (refused !== undefined || withdrawal !== undefined) {
    const problem = refused === undefined ? undefined : 'refused';
    return { agreement: undefined, line: refused, problem, withdrawal };
  }
  if (latest !== undefined) {
    return { ...latest, problem: undefined };
  }
  const isUnanswered = lines.some(({ dateProblem }) => dateProblem === 'unanswered');
  const problem = isUnanswered ? 'unanswered' : undefined;
  return { agreement: undefined, line: undefined, problem };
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

function chooseChange({ lead, lines }: KnownLines, fields: Fields): Change | undefined {
  const { agreement, line, withdrawal } = decideAgreement(lines, fields);
  const { agreedOn, lastDay } = lead;
  if (agreement !== undefined && line !== undefined) {
    const isNewer = lastDay === null || lastDay < agreement.day;
    return isNewer ? { ...agreement, lead, lineNumber: line.lineNumber } : undefined;
  }
  const isOver =
    withdrawal !== undefined && (withdrawal.on === null || withdrawal.on >= (agreedOn ?? ''));
  return isOver && agreedOn !== null
    ? { lead, lineNumber: withdrawal.line.lineNumber, day: agreedOn, answer: null }
    : undefined;
}

function chooseChanges(people: readonly KnownLines[], fields: Fields) {
  return people
    .flatMap((person) => chooseChange(person, fields) ?? [])
    .toSorted((left, right) => (left.lead.rowId < right.lead.rowId ? -1 : 1));
}

export function keepsUnclearDate(
  { lead, lines }: KnownLines,
  { fields, changed }: { fields: Fields; changed: ChangedLines },
) {
  return (
    lead.agreedOn !== null &&
    decideAgreement(lines, fields).problem === 'refused' &&
    !lines.some(({ lineNumber }) => changed.taken.has(lineNumber))
  );
}

export function countDateProblems(
  { accepted, known }: { accepted: readonly PersonLines[]; known: readonly KnownLines[] },
  { fields, changed }: { fields: Fields; changed: ChangedLines },
) {
  const people = [...accepted, ...known.filter(({ lead }) => lead.agreedOn === null)];
  const problems = [...accepted, ...known].map(({ lines }) => decideAgreement(lines, fields));
  const unread = [...accepted, ...known].flatMap(({ lines }) =>
    lines.filter(({ dateProblem }) => dateProblem === 'unread'),
  );
  return {
    unreadDateCount: unread.length,
    unansweredCount: problems.filter(({ problem }) => problem === 'unanswered').length,
    refusedCount: people.filter(({ lines }) => decideAgreement(lines, fields).problem === 'refused')
      .length,
    keptDateCount: known.filter((person) => keepsUnclearDate(person, { fields, changed })).length,
    takenDateCount: changed.taken.size,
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

async function lockUnchanged(transaction: Transaction, changes: readonly Change[], dayKey: string) {
  const rowIds = changes.map(({ lead }) => lead.rowId);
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
  return changes.filter(({ answer, day, lead }) => {
    const row = rows.get(lead.rowId);
    return (
      row?.storedDay === lead.storedDay &&
      (answer === null || row.deletedOn === null || row.deletedOn < day)
    );
  });
}

async function saveChanges(
  transaction: Transaction,
  changes: readonly Change[],
  keys: { day: string; answer: string },
) {
  const rowIds = changes.map(({ lead }) => lead.rowId);
  const days = changes.map(({ day }) => day);
  const answers = changes.map(({ answer }) => answer);
  const isTaken = sql`changed.new_answer is null`;
  await transaction
    .update(sheetRows)
    .set({
      values: sql`case when ${isTaken}
        then ${sheetRows.values} - ${sql.param([keys.day, keys.answer])}::text[]
        else ${sheetRows.values} || jsonb_build_object(
          ${keys.day}::text, changed.agreed_on::text, ${keys.answer}::text, changed.new_answer) end`,
      deletedAgreementOn: sql`case when ${isTaken}
        then greatest(${sheetRows.deletedAgreementOn}, changed.agreed_on)
        else ${sheetRows.deletedAgreementOn} end`,
      updatedAt: sql`clock_timestamp()`,
    })
    .from(
      sql`unnest(${sql.param(rowIds)}::uuid[], ${sql.param(days)}::date[], ${sql.param(answers)}::text[])
        as changed(row_id, agreed_on, new_answer)`,
    )
    .where(eq(sheetRows.id, sql`changed.row_id`));
}

export async function changeAgreements(
  transaction: Transaction,
  people: readonly KnownLines[],
  { columns, fields }: { columns: readonly ListColumn[]; fields: Fields },
): Promise<ChangedLines> {
  const fieldKeys = readFieldKeys(columns);
  const day = fieldKeys.get('agreed_to_ads_on');
  const changed = { taken: new Set<number>(), updated: new Set<number>() };
  if (day === undefined) {
    return changed;
  }
  const keys = { day: String(day), answer: String(fieldKeys.get('ads_agreement')) };
  for (const { items } of splitIntoBatches(chooseChanges(people, fields), batchSize)) {
    const unchanged = await lockUnchanged(transaction, items, keys.day);
    await saveChanges(transaction, unchanged, keys);
    for (const { answer, lineNumber } of unchanged) {
      changed[answer === null ? 'taken' : 'updated'].add(lineNumber);
    }
  }
  return changed;
}
