import {
  createLeadKeyIndex,
  findLatestDay,
  leadKeys,
  readAgreementAnswer,
} from '@swift-wing/shared';
import type { LeadField, LeadKey } from '@swift-wing/shared';
import { and, asc, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import type { Transaction } from '../create-database.ts';
import { sheetRows } from '../schema/index.ts';
import { chooseLastNo, readClearNo } from './choose-import-rows.ts';
import type { ClearNo, FileLines, ImportRow, PersonLines } from './choose-import-rows.ts';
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

export type KnownLines = FileLines & { lead: KnownLead };
export type DeletedDays = (keys: readonly LeadKey[]) => string | null;
type Fields = readonly (LeadField | null)[];
type Agreement = { day: string; answer: string };
type Decision = {
  agreement: Agreement | undefined;
  line: ImportRow | undefined;
  problem: 'refused' | 'unanswered' | undefined;
  withdrawal?: ClearNo | undefined;
};
type NewPerson = Decision & { cells: readonly string[]; deletedOn: string | null };
type Change = {
  person: KnownLines;
  lineNumber: number;
  kind: 'marked' | 'taken' | 'updated';
  agreement: Agreement | null;
  deletedOn: string | null;
};
export type ChangedLines = Record<'kept' | 'taken' | 'updated', ReadonlySet<number>> & {
  keptCount: number;
};

const listLines = ({ lines, noes }: FileLines) => [...lines, ...noes];

function readLastDay({ on }: ClearNo) {
  return on ?? new Date().toISOString().slice(0, 10);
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
    findLatestDay(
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
      lastDay: findLatestDay([lead.agreed_to_ads_on, deletedOn, findDeletedDay(keys)]),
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

function findClearNo(lines: readonly ImportRow[]) {
  return lines
    .map(readClearNo)
    .reduce<ClearNo | undefined>((last, no) => chooseLastNo(last, no), undefined);
}

function isAfter(latest: { agreement: Agreement } | undefined, no: ClearNo | undefined) {
  const withdrawnOn = no?.on ?? null;
  return latest !== undefined && withdrawnOn !== null && withdrawnOn < latest.agreement.day;
}

function decideAgreement(person: FileLines, fields: Fields): Decision {
  const lines = listLines(person);
  const latest = findLatestAgreement(person.lines, fields);
  const withdrawal = findClearNo(lines);
  const hasAgreedAgain = isAfter(latest, withdrawal);
  const refused = lines.find(
    (line) => line.dateProblem === 'refused' && !(hasAgreedAgain && line.withdrawal !== undefined),
  );
  if (refused !== undefined || (withdrawal !== undefined && !hasAgreedAgain)) {
    const problem = refused === undefined ? undefined : 'refused';
    return { agreement: undefined, line: refused, problem, withdrawal };
  }
  if (latest !== undefined) {
    return { ...latest, problem: undefined, withdrawal };
  }
  const isUnanswered = lines.some(({ dateProblem }) => dateProblem === 'unanswered');
  const problem = isUnanswered ? 'unanswered' : undefined;
  return { agreement: undefined, line: undefined, problem };
}

function writeAgreement(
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

function emptyAgreement(
  cells: readonly string[],
  { agreement, line, problem, withdrawal }: Decision,
  fields: Fields,
) {
  const isRefused = problem === 'refused' || withdrawal !== undefined;
  if (!fields.includes('agreed_to_ads_on') || (agreement === undefined && !isRefused)) {
    return cells;
  }
  const said = problem === 'refused' ? line?.cells[fields.indexOf('ads_agreement')] : undefined;
  return writeAgreement(cells, fields, { day: '', answer: said ?? '' });
}

export function prepareNewPeople(
  people: readonly PersonLines[],
  { fields, findDeletedDay }: { fields: Fields; findDeletedDay: DeletedDays },
): NewPerson[] {
  return people.map((person) => {
    const { keys, row } = person;
    const decision = decideAgreement(person, fields);
    const markedOn = findDeletedDay(keys);
    const { agreement, withdrawal } = decision;
    if (agreement !== undefined && (markedOn === null || markedOn < agreement.day)) {
      const cells = writeAgreement(row.cells, fields, agreement);
      return { ...decision, deletedOn: markedOn, cells };
    }
    return {
      ...{ ...decision, agreement: undefined },
      deletedOn: findLatestDay([markedOn, withdrawal && readLastDay(withdrawal)]),
      cells: emptyAgreement(row.cells, decision, fields),
    };
  });
}

function chooseTaking(person: KnownLines, no: ClearNo): Change | undefined {
  const { agreedOn } = person.lead;
  const isOlder = no.on !== null && agreedOn !== null && no.on < agreedOn;
  return isOlder
    ? undefined
    : {
        ...{ person, agreement: null, lineNumber: no.line.lineNumber },
        kind: agreedOn === null ? 'marked' : 'taken',
        deletedOn: findLatestDay([agreedOn, readLastDay(no)]),
      };
}

function chooseChange(person: KnownLines, fields: Fields): Change | undefined {
  const { agreement, line, withdrawal } = decideAgreement(person, fields);
  const { lastDay } = person.lead;
  if (agreement !== undefined && line !== undefined) {
    if (lastDay === null || lastDay < agreement.day) {
      const { lineNumber } = line;
      return { person, kind: 'updated', agreement, lineNumber, deletedOn: null };
    }
  }
  return withdrawal === undefined ? undefined : chooseTaking(person, withdrawal);
}

function chooseChanges(people: readonly KnownLines[], fields: Fields) {
  return people
    .flatMap((person) => chooseChange(person, fields) ?? [])
    .toSorted((left, right) => (left.person.lead.rowId < right.person.lead.rowId ? -1 : 1));
}

export function countDateProblems(
  { accepted, known }: { accepted: readonly PersonLines[]; known: readonly KnownLines[] },
  { fields, changed }: { fields: Fields; changed: ChangedLines },
) {
  const people = [...accepted, ...known.filter(({ lines }) => lines.length > 0)].map((person) => ({
    problem: decideAgreement(person, fields).problem,
    hasDate: 'lead' in person && person.lead.agreedOn !== null,
  }));
  const unread = [...accepted, ...known].flatMap(({ lines }) =>
    lines.filter(({ dateProblem }) => dateProblem === 'unread'),
  );
  const refused = people.filter(({ hasDate, problem }) => problem === 'refused' && !hasDate);
  return {
    unreadDateCount: unread.length,
    unansweredCount: people.filter(({ problem }) => problem === 'unanswered').length,
    refusedCount: fields.includes('agreed_to_ads_on') ? refused.length : 0,
    keptDateCount: changed.keptCount,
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
  const rowIds = changes.map(({ person }) => person.lead.rowId);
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
  return changes.filter(({ agreement, person: { lead } }) => {
    const row = rows.get(lead.rowId);
    return (
      row?.storedDay === lead.storedDay &&
      (agreement === null || row.deletedOn === null || row.deletedOn < agreement.day)
    );
  });
}

async function saveChanges(
  transaction: Transaction,
  changes: readonly Change[],
  keys: { day: string; answer: string },
) {
  const rowIds = changes.map(({ person }) => person.lead.rowId);
  const kinds = changes.map(({ kind }) => kind);
  const days = changes.map(({ agreement }) => agreement?.day ?? null);
  const answers = changes.map(({ agreement }) => agreement?.answer ?? null);
  const marks = changes.map(({ deletedOn }) => deletedOn);
  await transaction
    .update(sheetRows)
    .set({
      values: sql`case changed.kind
        when 'taken' then ${sheetRows.values} - ${sql.param([keys.day, keys.answer])}::text[]
        when 'updated' then ${sheetRows.values} || jsonb_build_object(
          ${keys.day}::text, changed.agreed_on::text, ${keys.answer}::text, changed.new_answer)
        else ${sheetRows.values} end`,
      deletedAgreementOn: sql`greatest(${sheetRows.deletedAgreementOn}, changed.deleted_on)`,
      updatedAt: sql`clock_timestamp()`,
    })
    .from(
      sql`unnest(${sql.param(rowIds)}::uuid[], ${sql.param(kinds)}::text[], ${sql.param(days)}::date[],
        ${sql.param(answers)}::text[], ${sql.param(marks)}::date[])
        as changed(row_id, kind, agreed_on, new_answer, deleted_on)`,
    )
    .where(eq(sheetRows.id, sql`changed.row_id`));
}

function countLines(
  people: readonly KnownLines[],
  changes: readonly Change[],
  fields: Fields,
): ChangedLines {
  const updated = changes.filter(({ kind }) => kind === 'updated');
  const told = new Set(updated.flatMap(({ person }) => listLines(person)));
  const taken = new Set<number>();
  for (const { lineNumber, person } of changes.filter(({ kind }) => kind === 'taken')) {
    const lines = listLines(person);
    if (!lines.some((line) => told.has(line))) {
      taken.add(lineNumber);
    }
    for (const line of lines) {
      told.add(line);
    }
  }
  const kept = new Set<number>();
  let keptCount = 0;
  for (const person of people.filter(({ lead }) => lead.agreedOn !== null)) {
    const lines = listLines(person);
    const isRefused = decideAgreement(person, fields).problem === 'refused';
    if (isRefused && !lines.some((line) => told.has(line))) {
      keptCount += 1;
      for (const line of lines.filter(({ dateProblem }) => dateProblem === 'refused')) {
        told.add(line);
        kept.add(line.lineNumber);
      }
    }
  }
  const numbers = updated.map(({ lineNumber }) => lineNumber);
  return { kept, keptCount, taken, updated: new Set(numbers) };
}

export async function changeAgreements(
  transaction: Transaction,
  people: readonly KnownLines[],
  { columns, fields }: { columns: readonly ListColumn[]; fields: Fields },
): Promise<ChangedLines> {
  const fieldKeys = readFieldKeys(columns);
  const day = fieldKeys.get('agreed_to_ads_on');
  const saved: Change[] = [];
  if (day !== undefined) {
    const keys = { day: String(day), answer: String(fieldKeys.get('ads_agreement')) };
    for (const { items } of splitIntoBatches(chooseChanges(people, fields), batchSize)) {
      const unchanged = await lockUnchanged(transaction, items, keys.day);
      await saveChanges(transaction, unchanged, keys);
      saved.push(...unchanged);
    }
  }
  return countLines(people, saved, fields);
}
