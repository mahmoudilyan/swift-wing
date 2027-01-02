import { maximumListLeads, readLeadField } from '@swift-wing/shared';
import type { ImportResult, LeadField, LeftOutRows } from '@swift-wing/shared';
import { and, asc, eq, exists, isNotNull, isNull, lt } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { importRejections, imports, sheets } from '../schema/index.ts';
import { chooseImportRows, rejectRow } from './choose-import-rows.ts';
import type { ImportRejection, ImportRow, PersonLines } from './choose-import-rows.ts';
import { recordEvents } from './events.ts';
import { readFoundOrigins } from './found-contacts.ts';
import { splitIntoBatches } from './id-lists.ts';
import {
  changeAgreements,
  countDateProblems,
  keepDeletedDays,
  listKnownLeads,
  prepareNewPeople,
  readDeletedDays,
} from './import-agreements.ts';
import type { ChangedLines, DeletedDays, KnownLead, KnownLines } from './import-agreements.ts';
import { addColumns, describeFieldColumns, listColumns } from './list-columns.ts';
import type { ListColumn, NewColumn } from './list-columns.ts';
import { appendRows } from './append-rows.ts';
import { refreshSheetStats } from './list-stats.ts';
import { lockList, lockRequest } from './lock-list.ts';
import { createSheet } from './sheets.ts';

const batchSize = 5000;
const keptDate = 'No clear yes in the file, still has a date';
const takenDate = 'Said no or withdrew, date taken away';

export type ImportTarget =
  | { kind: 'field'; field: LeadField }
  | { kind: 'column'; columnId: string }
  | { kind: 'new'; name: string };

export type LeadImport = {
  workspaceId: string;
  requestId: string;
  destination: { name: string } | { listId: string };
  fileName: string;
  fileColumns: readonly string[];
  targets: readonly ImportTarget[];
  rows: readonly ImportRow[];
  rejections: readonly ImportRejection[];
};

export type LeadImportResult =
  | { status: 'imported'; importId: string; listId: string }
  | { status: 'no_room'; room: number }
  | { status: 'not_found' | 'live_list' | 'columns_changed' | 'other_workspace' };

async function findRequest(
  transaction: Transaction,
  { workspaceId, requestId }: LeadImport,
): Promise<LeadImportResult | undefined> {
  await lockRequest(transaction, requestId);
  const [found] = await transaction
    .select({ importId: imports.id, listId: sheets.id, workspaceId: sheets.workspaceId })
    .from(imports)
    .innerJoin(sheets, eq(sheets.id, imports.sheetId))
    .where(eq(imports.requestId, requestId));
  if (found === undefined) {
    return undefined;
  }
  const { importId, listId } = found;
  return found.workspaceId === workspaceId
    ? { status: 'imported', importId, listId }
    : { status: 'other_workspace' };
}

type Destination = {
  listId: string | undefined;
  existing: ListColumn[];
  knownLeads: KnownLead[];
  findDeletedDay: DeletedDays;
};

async function readDestination(
  transaction: Transaction,
  { workspaceId, destination }: LeadImport,
): Promise<Destination | 'not_found' | 'live_list'> {
  if ('name' in destination) {
    return { listId: undefined, existing: [], knownLeads: [], findDeletedDay: () => null };
  }
  const { listId } = destination;
  const list = await lockList(transaction, { workspaceId, sheetId: listId });
  if (list === undefined) {
    return 'not_found';
  }
  if (list.isLive) {
    return 'live_list';
  }
  const existing = await listColumns(transaction, listId);
  const findDeletedDay = await readDeletedDays(transaction, listId, existing);
  const known = { columns: existing, findDeletedDay };
  const knownLeads = await listKnownLeads(transaction, listId, known);
  return { listId, existing, knownLeads, findDeletedDay };
}

function matchTarget(target: ImportTarget, columns: readonly ListColumn[]) {
  switch (target.kind) {
    case 'field':
      return columns.find(({ field }) => field === target.field);
    case 'column':
      return columns.find(({ id }) => id === target.columnId);
    case 'new':
      return undefined;
  }
}

function foldName(name: string) {
  return name.trim().toLowerCase();
}

function isOutdated(target: ImportTarget, columns: readonly ListColumn[]) {
  return target.kind === 'new'
    ? columns.some(({ name }) => foldName(name) === foldName(target.name))
    : target.kind === 'column' && matchTarget(target, columns) === undefined;
}

function describeMissing(
  targets: readonly ImportTarget[],
  existing: readonly ListColumn[],
): NewColumn[] {
  const names = targets.flatMap((target) => (target.kind === 'new' ? [target.name] : []));
  const taken = [...existing, ...names.map((name) => ({ name, field: null }))];
  const fields = targets.flatMap((target) => (target.kind === 'field' ? [target.field] : []));
  const fieldColumns = new Map(
    describeFieldColumns(fields, taken).map((column) => [column.field, column]),
  );
  const missing = targets.flatMap((target): NewColumn[] => {
    if (target.kind === 'new') {
      return [{ name: target.name, field: null }];
    }
    const column = target.kind === 'field' ? fieldColumns.get(target.field) : undefined;
    return column === undefined ? [] : [column];
  });
  return missing.toSorted(
    (left, right) => Number(right.field === 'name') - Number(left.field === 'name'),
  );
}

function readFields(targets: readonly ImportTarget[], existing: readonly ListColumn[]) {
  return targets.map((target) =>
    target.kind === 'field'
      ? target.field
      : readLeadField(matchTarget(target, existing)?.field ?? null),
  );
}

async function openColumns(
  transaction: Transaction,
  listId: string,
  { targets, existing }: { targets: readonly ImportTarget[]; existing: readonly ListColumn[] },
): Promise<ListColumn[]> {
  const added = await addColumns(transaction, listId, describeMissing(targets, existing));
  return targets.map((target) => {
    const column =
      target.kind === 'new'
        ? added.find(({ name, field }) => field === null && name === target.name)
        : matchTarget(target, [...existing, ...added]);
    if (column === undefined) {
      throw new Error('The list has no column for an imported value');
    }
    return column;
  });
}

type ImportCounts = Record<
  | 'datedCount'
  | 'importedCount'
  | 'keptDateCount'
  | 'refusedCount'
  | 'takenDateCount'
  | 'unansweredCount'
  | 'unreadDateCount'
  | 'updatedCount',
  number
>;

async function saveImport(
  transaction: Transaction,
  {
    listId,
    counts,
    rejections,
    request,
  }: {
    listId: string;
    counts: ImportCounts;
    rejections: readonly ImportRejection[];
    request: LeadImport;
  },
) {
  const [created] = await transaction
    .insert(imports)
    .values({
      sheetId: listId,
      requestId: request.requestId,
      fileName: request.fileName,
      columns: [...request.fileColumns],
      ...counts,
      rejectedCount: rejections.length,
    })
    .returning({ id: imports.id });
  if (created === undefined) {
    throw new Error('The import was not recorded');
  }
  for (const { items } of splitIntoBatches(rejections, batchSize)) {
    await transaction.insert(importRejections).values(
      items.map(({ lineNumber, summary, original, reason }) => ({
        importId: created.id,
        lineNumber,
        summary,
        reason,
        values: [...original],
      })),
    );
  }
  return created.id;
}

function describeRejection(
  { kept, taken }: ChangedLines,
  { lineNumber }: ImportRow,
  other: string,
) {
  if (taken.has(lineNumber)) {
    return takenDate;
  }
  return kept.has(lineNumber) ? keptDate : other;
}

async function saveLeads(
  transaction: Transaction,
  request: LeadImport,
  {
    listId,
    columns,
    existing,
    fields,
    accepted,
    known,
    findDeletedDay,
  }: {
    listId: string;
    columns: readonly ListColumn[];
    existing: readonly ListColumn[];
    fields: readonly (LeadField | null)[];
    accepted: readonly PersonLines[];
    known: readonly KnownLines[];
    findDeletedDay: DeletedDays;
  },
): Promise<LeadImportResult> {
  const { workspaceId } = request;
  const people = prepareNewPeople(accepted, { fields, findDeletedDay });
  const rows = people.map(({ cells }) => cells);
  const origins = await readFoundOrigins(transaction, { workspaceId, columns, rows });
  const rowIds = await appendRows(transaction, listId, { columns, rows, origins });
  await keepDeletedDays(transaction, rowIds, people);
  await recordEvents(transaction, [
    { kind: 'lead_joined_list', workspaceId, sheetId: listId, rowIds },
  ]);
  const changed = await changeAgreements(transaction, known, {
    columns: [...existing, ...columns],
    fields,
  });
  await refreshSheetStats(transaction, { sheetId: listId });
  const dated = people.flatMap(({ agreement, line }) => (agreement === undefined ? [] : [line]));
  const counts = {
    importedCount: rowIds.length,
    datedCount: dated.length,
    ...countDateProblems({ accepted, known }, { fields, changed }),
    updatedCount: changed.updated.size,
  };
  const usedLines = new Set(dated);
  const repeated = accepted.flatMap(({ lines: [first, ...others] }) =>
    others.map((line) => {
      const reason = `Same person as line ${String(first?.lineNumber)}`;
      const words = usedLines.has(line) ? `${reason}, date used` : reason;
      return rejectRow(line, describeRejection(changed, line, words));
    }),
  );
  const inList = known
    .flatMap(({ lines }) => lines)
    .filter(({ lineNumber }) => !changed.updated.has(lineNumber))
    .map((line) => rejectRow(line, describeRejection(changed, line, 'Already in this list')));
  const leftOut = request.rejections.map(({ row, ...rejection }) =>
    row === undefined
      ? rejection
      : { ...rejection, reason: describeRejection(changed, row, rejection.reason) },
  );
  const rejections = [...leftOut, ...repeated, ...inList];
  const importId = await saveImport(transaction, { listId, request, counts, rejections });
  return { status: 'imported', importId, listId };
}

export function importLeads(database: Database, request: LeadImport): Promise<LeadImportResult> {
  return database.transaction(async (transaction): Promise<LeadImportResult> => {
    const earlier = await findRequest(transaction, request);
    if (earlier !== undefined) {
      return earlier;
    }
    const { workspaceId, destination, targets } = request;
    const found = await readDestination(transaction, request);
    if (typeof found === 'string') {
      return { status: found };
    }
    const { existing, findDeletedDay, knownLeads } = found;
    if (targets.some((target) => isOutdated(target, existing))) {
      return { status: 'columns_changed' };
    }
    const fields = readFields(targets, existing);
    const chosen = chooseImportRows(request, { fields, knownLeads });
    const room = maximumListLeads - knownLeads.length;
    if (chosen.accepted.length > room) {
      return { status: 'no_room', room: Math.max(0, room) };
    }
    const name = 'name' in destination ? destination.name : '';
    const listId = found.listId ?? (await createSheet(transaction, { workspaceId, name }));
    const columns = await openColumns(transaction, listId, { targets, existing });
    return saveLeads(transaction, request, {
      ...{ listId, columns, existing, fields, findDeletedDay },
      ...chosen,
    });
  });
}

type ImportRequest = { workspaceId: string; importId: string };

async function findImport(database: Database, { workspaceId, importId }: ImportRequest) {
  const kept = database
    .select({ lineNumber: importRejections.lineNumber })
    .from(importRejections)
    .where(and(eq(importRejections.importId, imports.id), isNotNull(importRejections.values)));
  const [found] = await database
    .select({
      listId: sheets.id,
      listName: sheets.name,
      fileName: imports.fileName,
      columns: imports.columns,
      importedCount: imports.importedCount,
      rejectedCount: imports.rejectedCount,
      datedCount: imports.datedCount,
      unreadDateCount: imports.unreadDateCount,
      unansweredCount: imports.unansweredCount,
      refusedCount: imports.refusedCount,
      keptDateCount: imports.keptDateCount,
      takenDateCount: imports.takenDateCount,
      updatedCount: imports.updatedCount,
      canDownload: exists(kept).mapWith(Boolean),
    })
    .from(imports)
    .innerJoin(sheets, eq(sheets.id, imports.sheetId))
    .where(
      and(eq(imports.id, importId), eq(sheets.workspaceId, workspaceId), isNull(sheets.deletedAt)),
    );
  return found;
}

export async function findImportResult(
  database: Database,
  { shownRejections, ...request }: ImportRequest & { shownRejections: number },
): Promise<ImportResult | undefined> {
  const found = await findImport(database, request);
  if (found === undefined) {
    return undefined;
  }
  const rejections = await database
    .select({
      lineNumber: importRejections.lineNumber,
      summary: importRejections.summary,
      reason: importRejections.reason,
    })
    .from(importRejections)
    .where(eq(importRejections.importId, request.importId))
    .orderBy(asc(importRejections.lineNumber))
    .limit(shownRejections);
  return {
    listId: found.listId,
    listName: found.listName,
    fileName: found.fileName,
    importedCount: found.importedCount,
    rejectedCount: found.rejectedCount,
    datedCount: found.datedCount,
    unreadDateCount: found.unreadDateCount,
    unansweredCount: found.unansweredCount,
    refusedCount: found.refusedCount,
    keptDateCount: found.keptDateCount,
    takenDateCount: found.takenDateCount,
    updatedCount: found.updatedCount,
    canDownload: found.canDownload,
    rejections,
  };
}

export async function findLeftOutRows(
  database: Database,
  request: ImportRequest,
): Promise<LeftOutRows | 'gone' | undefined> {
  const found = await findImport(database, request);
  if (found === undefined) {
    return undefined;
  }
  const { fileName, columns, canDownload } = found;
  if (!canDownload) {
    return 'gone';
  }
  const rejections = await database
    .select({ values: importRejections.values, reason: importRejections.reason })
    .from(importRejections)
    .where(eq(importRejections.importId, request.importId))
    .orderBy(asc(importRejections.lineNumber));
  return {
    fileName,
    columns,
    rows: rejections.map(({ values, reason }) => [...(values ?? []), reason]),
  };
}

export async function forgetLeftOutRows(
  database: Database,
  { before }: { before: Date },
): Promise<number> {
  const old = database
    .select({ id: imports.id })
    .from(imports)
    .where(and(eq(imports.id, importRejections.importId), lt(imports.createdAt, before)));
  const { rowCount } = await database
    .update(importRejections)
    .set({ values: null })
    .where(and(isNotNull(importRejections.values), exists(old)));
  return rowCount ?? 0;
}
