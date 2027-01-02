import type { DetailOrigins, LeadField } from '@swift-wing/shared';
import type { PhoneDetails } from '@swift-wing/shared/phone';
import { and, asc, eq, gt, inArray, isNotNull, isNull } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { audienceAdditions, sheetRows, sheets } from '../schema/index.ts';
import { addAudienceBlocks } from './audience-blocks.ts';
import type { LeadBlocks } from './audience-blocks.ts';
import { listColumns, readFieldKeys } from './list-columns.ts';
import type { FieldKeys } from './list-columns.ts';
import { createPhoneReader } from './lead-phone.ts';
import { groupOtherPlaces, listOtherLeads } from './other-places.ts';
import type { OtherPlace } from './other-places.ts';
import { readOptedOutPeople } from './opted-out-people.ts';
import type { OptedOutPeople } from './opted-out-people.ts';
import { createLeadReaders, readLeadOrigins, readLeadValues } from './read-lead-values.ts';
import type { LeadReaders, LeadTexts } from './read-lead-values.ts';
import { findSourceLeads } from './source-leads.ts';

type Reader = Pick<Database, 'select' | 'selectDistinct'>;

export type AudienceLead = LeadBlocks & {
  rowId: string;
  lead: LeadTexts;
  origins: DetailOrigins;
  agreement: { on: string; how: string } | null;
  phone: PhoneDetails | null;
  other: readonly OtherPlace[];
  isPersonLost: boolean;
};

export type AudienceLeadsRequest = {
  workspaceId: string;
  sheetId: string | null;
  audienceId?: string;
  after: string | null;
  limit: number;
};

type Row = Pick<typeof sheetRows.$inferSelect, 'id' | 'origins' | 'sheetId' | 'values'> &
  Pick<typeof sheets.$inferSelect, 'isLive' | 'source'> & { isListDeleted: boolean };

const rowFields = {
  id: sheetRows.id,
  sheetId: sheetRows.sheetId,
  values: sheetRows.values,
  origins: sheetRows.origins,
  source: sheets.source,
  isLive: sheets.isLive,
  isListDeleted: isNotNull(sheets.deletedAt).mapWith(Boolean),
};

function listOwnRows(database: Reader, request: AudienceLeadsRequest): Promise<Row[]> {
  const { sheetId, after, limit } = request;
  if (sheetId === null) {
    return Promise.resolve([]);
  }
  return database
    .select(rowFields)
    .from(sheetRows)
    .innerJoin(sheets, eq(sheets.id, sheetRows.sheetId))
    .where(
      and(
        eq(sheetRows.sheetId, sheetId),
        after === null ? undefined : gt(sheetRows.id, after),
        isNull(sheetRows.deletedAt),
      ),
    )
    .orderBy(asc(sheetRows.id))
    .limit(limit);
}

function listAddedRows(database: Reader, request: AudienceLeadsRequest): Promise<Row[]> {
  const { workspaceId, audienceId, after, limit } = request;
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
        isNull(sheetRows.deletedAt),
        isNull(sheets.deletedAt),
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

async function readKeysBySheet(database: Reader, sheetIds: readonly string[]) {
  const keys = new Map<string, FieldKeys>();
  for (const sheetId of new Set(sheetIds)) {
    keys.set(sheetId, readFieldKeys(await listColumns(database, sheetId)));
  }
  return keys;
}

function readAgreement({ agreed_to_ads_on: on, ads_agreement: how }: LeadTexts) {
  return on === null || how === null ? null : { on, how };
}

async function readRows(database: Reader, rows: readonly Row[], readers: LeadReaders) {
  const fieldKeys = await readKeysBySheet(
    database,
    rows.map(({ sheetId }) => sheetId),
  );
  const isFrozen = ({ isListDeleted, isLive }: Row) => isLive && isListDeleted;
  const sources = await findSourceLeads(
    database,
    rows.filter(isFrozen).map(({ id }) => id),
  );
  return rows.map((row) => {
    const { id: rowId, isListDeleted, origins, source, values } = row;
    const keys: FieldKeys = fieldKeys.get(row.sheetId) ?? new Map<LeadField, number>();
    const lead = readLeadValues(values, keys, readers);
    return {
      ...(sources.get(rowId) ?? { rowId, lead, origins: readLeadOrigins(origins, lead, keys) }),
      isPersonLost: isFrozen(row) && !sources.has(rowId),
      isFollowed: source === 'leads',
      isIndexed: !isListDeleted || sources.has(rowId),
    };
  });
}

async function describeRows(
  database: Reader,
  {
    workspaceId,
    rows,
    optedOut,
    readers,
  }: { workspaceId: string; rows: Row[]; optedOut: OptedOutPeople; readers: LeadReaders },
): Promise<AudienceLead[]> {
  const readPhone = createPhoneReader();
  const read = await readRows(database, rows, readers);
  const [leads, otherLeads] = await Promise.all([
    addAudienceBlocks(database, {
      ...{ workspaceId, optedOut },
      leads: read.map(({ rowId, lead, origins, isPersonLost }) => ({
        ...{ rowId, lead, origins, isPersonLost },
        agreement: readAgreement(lead),
        phone: readPhone(lead),
      })),
    }),
    listOtherLeads(
      database,
      workspaceId,
      read.filter(({ isFollowed, isPersonLost }) => isFollowed && !isPersonLost),
    ),
  ]);
  const readOtherPlaces = groupOtherPlaces(otherLeads, readPhone);
  return leads.map((lead) => ({ ...lead, other: readOtherPlaces(lead.rowId) }));
}

export async function readAudienceLeads(
  database: Reader,
  { onPage, ...request }: Omit<AudienceLeadsRequest, 'after'> & { onPage?: () => void },
): Promise<AudienceLead[]> {
  const { limit, workspaceId } = request;
  const optedOut = await readOptedOutPeople(database, workspaceId);
  const readers = createLeadReaders();
  const leads: AudienceLead[] = [];
  let rows = await listRows(database, { ...request, after: null });
  while (rows.length > 0) {
    const after = rows.at(-1)?.id ?? null;
    const [page, nextRows] = await Promise.all([
      describeRows(database, { workspaceId, rows, optedOut, readers }),
      rows.length < limit ? [] : listRows(database, { ...request, after }),
    ]);
    for (const lead of page) {
      leads.push(lead);
    }
    rows = nextRows;
    onPage?.();
  }
  return leads;
}
