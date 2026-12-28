import { leadKeys, readEmail } from '@swift-wing/shared';
import type { LeadField } from '@swift-wing/shared';
import { and, asc, eq, gt, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import {
  audienceAdditions,
  emailChecks,
  enrichedCells,
  leads,
  lookups,
  runs,
  sheetRows,
  sheets,
} from '../schema/index.ts';
import { findDoNotContact, hasDoNotContact } from './do-not-contact.ts';
import { isOneOf } from './id-lists.ts';
import { listColumns, readFieldKeys } from './list-columns.ts';
import type { ListColumn } from './list-columns.ts';
import { readLeadValues } from './read-lead-values.ts';
import type { LeadTexts } from './read-lead-values.ts';

type Reader = Pick<Database, 'select' | 'selectDistinct'>;

export type AudienceLead = {
  rowId: string;
  lead: LeadTexts;
  isOptedOut: boolean;
  isEmailOwn: boolean;
  isPhoneOwn: boolean;
};

export type AudienceLeadsRequest = {
  workspaceId: string;
  sheetId: string | null;
  audienceId?: string;
  after: string | null;
  limit: number;
  findsOwnDetails: boolean;
  includesDeleted?: boolean;
};

type Row = { id: string; sheetId: string; values: Record<string, string> };

const rowFields = { id: sheetRows.id, sheetId: sheetRows.sheetId, values: sheetRows.values };

function listOwnRows(database: Reader, request: AudienceLeadsRequest): Promise<Row[]> {
  const { sheetId, after, limit, includesDeleted = false } = request;
  if (sheetId === null) {
    return Promise.resolve([]);
  }
  return database
    .select(rowFields)
    .from(sheetRows)
    .where(
      and(
        eq(sheetRows.sheetId, sheetId),
        after === null ? undefined : gt(sheetRows.id, after),
        includesDeleted ? undefined : isNull(sheetRows.deletedAt),
      ),
    )
    .orderBy(asc(sheetRows.id))
    .limit(limit);
}

function listAddedRows(database: Reader, request: AudienceLeadsRequest): Promise<Row[]> {
  const { workspaceId, audienceId, after, limit, includesDeleted = false } = request;
  if (audienceId === undefined) {
    return Promise.resolve([]);
  }
  const added = database
    .selectDistinct({ rowId: audienceAdditions.rowId })
    .from(audienceAdditions)
    .where(eq(audienceAdditions.audienceId, audienceId));
  return database
    .select(rowFields)
    .from(sheetRows)
    .innerJoin(sheets, and(eq(sheets.id, sheetRows.sheetId), eq(sheets.workspaceId, workspaceId)))
    .where(
      and(
        inArray(sheetRows.id, added),
        after === null ? undefined : gt(sheetRows.id, after),
        ...(includesDeleted ? [] : [isNull(sheetRows.deletedAt), isNull(sheets.deletedAt)]),
      ),
    )
    .orderBy(asc(sheetRows.id))
    .limit(limit);
}

async function listRows(database: Reader, request: AudienceLeadsRequest) {
  const [own, added] = await Promise.all([
    listOwnRows(database, request),
    listAddedRows(database, request),
  ]);
  const rows = new Map([...own, ...added].map((row) => [row.id, row]));
  return [...rows.values()]
    .toSorted((left, right) => (left.id < right.id ? -1 : 1))
    .slice(0, request.limit);
}

async function readColumns(database: Reader, sheetIds: readonly string[]) {
  const columns = new Map<string, ListColumn[]>();
  for (const sheetId of new Set(sheetIds)) {
    columns.set(sheetId, await listColumns(database, sheetId));
  }
  return columns;
}

async function listFoundCells(
  database: Reader,
  rows: readonly Row[],
  columns: ReadonlyMap<string, readonly ListColumn[]>,
  field: LeadField,
) {
  const columnIds = [...columns.values()].flatMap((list) =>
    list.filter((column) => column.field === field).map(({ id }) => id),
  );
  const found = await database
    .select({ rowId: enrichedCells.rowId })
    .from(enrichedCells)
    .where(
      and(
        isOneOf(
          enrichedCells.rowId,
          rows.map(({ id }) => id),
        ),
        isOneOf(enrichedCells.columnId, columnIds),
        isNotNull(enrichedCells.valueRunId),
      ),
    );
  return new Set(found.map(({ rowId }) => rowId));
}

async function listFoundTexts(
  database: Reader,
  { workspaceId, emails, phones }: { workspaceId: string; emails: string[]; phones: string[] },
) {
  const checked = await database
    .select({ text: emailChecks.email })
    .from(emailChecks)
    .where(
      and(
        eq(emailChecks.workspaceId, workspaceId),
        sql`${emailChecks.email} = any(${sql.param(emails)}::text[])`,
      ),
    );
  const value = sql<string>`lower(btrim(${lookups.value}))`;
  const digits = sql<string>`regexp_replace(${lookups.value}, '\\D', '', 'g')`;
  const found = await database
    .selectDistinct({ value, digits })
    .from(lookups)
    .innerJoin(runs, eq(runs.id, lookups.runId))
    .innerJoin(sheets, and(eq(sheets.id, runs.sheetId), eq(sheets.workspaceId, workspaceId)))
    .where(
      sql`${lookups.value} is not null and (${value} = any(${sql.param(emails)}::text[])
        or ${digits} = any(${sql.param(phones)}::text[]))`,
    );
  const phone = sql<string>`regexp_replace(${leads.phone}, '\\D', '', 'g')`;
  const fromStores = await database
    .selectDistinct({ email: leads.workEmail, phone })
    .from(leads)
    .innerJoin(sheetRows, and(eq(sheetRows.id, leads.rowId), sheetRows.hasFoundContacts))
    .where(
      and(
        eq(leads.workspaceId, workspaceId),
        sql`(${leads.workEmail} = any(${sql.param(emails)}::text[])
          or ${phone} = any(${sql.param(phones)}::text[]))`,
      ),
    );
  return new Set([
    ...checked.map(({ text }) => text),
    ...found.flatMap((row) => [row.value, row.digits]),
    ...fromStores.flatMap((row) => [row.email, row.phone]),
  ]);
}

async function listImportedEmails(
  database: Reader,
  { workspaceId, emails }: { workspaceId: string; emails: string[] },
) {
  const found = await database
    .selectDistinct({ email: leads.workEmail })
    .from(leads)
    .innerJoin(sheets, eq(sheets.id, leads.sheetId))
    .where(
      and(
        eq(leads.workspaceId, workspaceId),
        eq(sheets.source, 'csv'),
        isNull(sheets.deletedAt),
        sql`${leads.workEmail} = any(${sql.param(emails)}::text[])`,
      ),
    );
  return new Set(found.map(({ email }) => email));
}

async function listImportedSheets(database: Reader, sheetIds: readonly string[]) {
  const found = await database
    .select({ id: sheets.id })
    .from(sheets)
    .where(and(isOneOf(sheets.id, sheetIds), eq(sheets.source, 'csv')));
  return new Set(found.map(({ id }) => id));
}

type KnownLead = Row & { lead: LeadTexts };
type OwnDetails = (known: KnownLead) => Pick<AudienceLead, 'isEmailOwn' | 'isPhoneOwn'>;

function readEmailKey({ work_email: email }: LeadTexts) {
  return email === null ? undefined : readEmail(email);
}

function readPhoneKey({ phone }: LeadTexts) {
  return phone?.replaceAll(/\D/g, '') ?? '';
}

async function findOwnDetails(
  database: Reader,
  workspaceId: string,
  known: readonly KnownLead[],
  columns: ReadonlyMap<string, readonly ListColumn[]>,
): Promise<OwnDetails> {
  const emails = known.flatMap(({ lead }) => readEmailKey(lead) ?? []);
  const phones = known.map(({ lead }) => readPhoneKey(lead)).filter((phone) => phone !== '');
  const [foundEmailCells, foundPhoneCells, foundTexts, importedEmails, importedSheets] =
    await Promise.all([
      listFoundCells(database, known, columns, 'work_email'),
      listFoundCells(database, known, columns, 'phone'),
      listFoundTexts(database, { workspaceId, emails, phones }),
      listImportedEmails(database, { workspaceId, emails }),
      listImportedSheets(database, [...columns.keys()]),
    ]);
  return ({ id, sheetId, lead }) => {
    const email = readEmailKey(lead);
    const isImported = importedSheets.has(sheetId);
    return {
      isEmailOwn:
        email !== undefined &&
        !foundEmailCells.has(id) &&
        !foundTexts.has(email) &&
        (isImported || importedEmails.has(email)),
      isPhoneOwn: isImported && !foundPhoneCells.has(id) && !foundTexts.has(readPhoneKey(lead)),
    };
  };
}

export async function readAudienceLeads(
  database: Reader,
  request: AudienceLeadsRequest,
): Promise<{ leads: AudienceLead[]; next: string | null }> {
  const { workspaceId, limit, findsOwnDetails } = request;
  const rows = await listRows(database, request);
  const columns = await readColumns(
    database,
    rows.map(({ sheetId }) => sheetId),
  );
  const fieldKeys = new Map(
    [...columns].map(([sheetId, list]) => [sheetId, readFieldKeys(list)] as const),
  );
  const known = rows.map((row) => {
    const lead = readLeadValues(row.values, fieldKeys.get(row.sheetId) ?? new Map());
    return { ...row, lead };
  });
  const keys = (await hasDoNotContact(database, workspaceId))
    ? known.map(({ lead }) => leadKeys(lead))
    : [];
  const [optedOut, readOwnDetails] = await Promise.all([
    findDoNotContact(database, { workspaceId, keys: keys.flat() }),
    findsOwnDetails
      ? findOwnDetails(database, workspaceId, known, columns)
      : () => ({ isEmailOwn: false, isPhoneOwn: false }),
  ]);
  return {
    leads: known.map((row, index) => ({
      rowId: row.id,
      lead: row.lead,
      isOptedOut: optedOut.find(keys[index] ?? []) !== undefined,
      ...readOwnDetails(row),
    })),
    next: rows.length < limit ? null : (rows.at(-1)?.id ?? null),
  };
}
