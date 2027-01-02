import { randomUUID } from 'node:crypto';
import type { LeadSelection, LookupOutput, RunGroups } from '@swift-wing/shared';
import { eq } from 'drizzle-orm';
import type { Database } from '../src/create-database.ts';
import {
  beginRun,
  ensureEnrichmentColumn,
  ensureWorkspace,
  listLiveColumns,
  reserveLookup,
  saveAttemptOutcome,
  saveCellResult,
  settleLookup,
  startColumnRun,
  takeRows,
} from '../src/index.ts';
import { sheetRows, sheets, workspaces } from '../src/schema/index.ts';
import { importTestFile, toRows } from './import-file.ts';

type EnrichedListOptions = {
  leads?: readonly (readonly [name: string, company: string])[];
  workspaceId?: string;
  output?: LookupOutput;
  monthlyAllowanceMicros?: number | null;
};

type StartOptions = {
  selection?: LeadSelection;
  include?: Partial<RunGroups>;
  limitMicros?: number | null;
  columnId?: string;
};

export type LeadResult = 'found' | 'not_found' | 'error';

export const at = new Date('2026-12-15T12:00:00Z');
export const noGroups: RunGroups = { failed: false, notFound: false, found: false, typed: false };
export const firstEndpointId = 'crawl4ai.people.email.find';
export const firstPriceMicros = 990;
const costMicros = 900;

export function createLeads(count: number) {
  return Array.from(
    { length: count },
    (_, index) => [`Lead ${String(index + 1)}`, `Company ${String(index + 1)}`] as const,
  );
}

export async function createWorkspace(
  database: Database,
  monthlyAllowanceMicros: number | null = null,
) {
  return ensureWorkspace(database, {
    clerkOrganizationId: `org_${randomUUID()}`,
    monthlyAllowanceMicros,
  });
}

async function importLeads(
  database: Database,
  workspaceId: string,
  leads: readonly (readonly string[])[],
) {
  const { listId: sheetId } = await importTestFile(database, {
    workspaceId,
    name: 'Clinic owners',
    rows: toRows(leads),
  });
  const [name, company] = await listLiveColumns(database, sheetId);
  if (name === undefined || company === undefined) {
    throw new Error('The columns were not imported');
  }
  const rows = await database
    .select({ id: sheetRows.id })
    .from(sheetRows)
    .where(eq(sheetRows.sheetId, sheetId))
    .orderBy(sheetRows.position);
  return {
    sheetId,
    nameColumnId: name.id,
    companyColumnId: company.id,
    rowIds: rows.map(({ id }) => id),
  };
}

export async function createEnrichedList(
  database: Database,
  {
    leads = createLeads(5),
    monthlyAllowanceMicros = null,
    output = 'work_email',
    workspaceId: existing,
  }: EnrichedListOptions = {},
) {
  const workspaceId = existing ?? (await createWorkspace(database, monthlyAllowanceMicros));
  const sheet = await importLeads(database, workspaceId, leads);
  const reference = { workspaceId, sheetId: sheet.sheetId };

  async function addColumn(wanted: LookupOutput) {
    const added = await ensureEnrichmentColumn(database, {
      ...reference,
      output: wanted,
      inputs: [
        { name: 'name', columnId: sheet.nameColumnId },
        { name: 'company', columnId: sheet.companyColumnId },
      ],
    });
    if (added.status !== 'added') {
      throw new Error(`The column was not added: ${added.status}`);
    }
    return added.columnId;
  }

  const columnId = await addColumn(output);

  function start({ include, limitMicros = 1_000_000, selection, ...rest }: StartOptions = {}) {
    return startColumnRun(database, {
      ...reference,
      columnId: rest.columnId ?? columnId,
      selection: selection ?? { kind: 'all' },
      include: { ...noGroups, ...include },
      limitMicros,
    });
  }

  async function startRun(options: StartOptions = {}) {
    const result = await start(options);
    if (result.status !== 'started') {
      throw new Error(`The run did not start: ${result.status}`);
    }
    return { workspaceId, runId: result.runId };
  }

  return { ...sheet, ...reference, columnId, reference, addColumn, start, startRun };
}

export type EnrichedList = Awaited<ReturnType<typeof createEnrichedList>>;

export function rowAt({ rowIds }: Pick<EnrichedList, 'rowIds'>, index: number) {
  const rowId = rowIds[index];
  if (rowId === undefined) {
    throw new Error(`The list has no row ${String(index)}`);
  }
  return rowId;
}

type Run = { workspaceId: string; runId: string };
type RowOfRun = Run & { rowId: string; pass?: number };

export async function reserveFirst(
  database: Database,
  { pass = 1, ...row }: RowOfRun,
  overrides: { endpointId?: string; position?: number; priceMicros?: number } = {},
) {
  const reserved = await reserveLookup(database, {
    ...row,
    pass,
    position: 1,
    endpointId: firstEndpointId,
    inputHash: `hash-${row.rowId}`,
    priceMicros: firstPriceMicros,
    tokenFingerprint: 'fingerprint',
    at,
    ...overrides,
  });
  if (!('lookupId' in reserved)) {
    throw new Error(`The lookup was not reserved: ${reserved.kind}`);
  }
  return reserved.lookupId;
}

const answers = {
  found: { status: 'found', costMicros, value: 'ada@example.com', verification: 'verified' },
  not_found: { status: 'not_found', costMicros: 0 },
  error: { status: 'failed', costMicros: 0, failureReason: 'source_error' },
} as const;

const outcomes = { found: 'accepted', not_found: 'not_found', error: 'failed' } as const;

export async function finishRow(
  database: Database,
  row: RowOfRun,
  result: LeadResult,
  value: string = answers.found.value,
) {
  const { pass = 1, ...cell } = row;
  const lookupId = await reserveFirst(database, row);
  const answer = result === 'found' ? { ...answers.found, value } : answers[result];
  await settleLookup(database, { ...cell, lookupId, answer });
  await saveAttemptOutcome(database, { ...cell, pass, position: 1, outcome: outcomes[result] });
  return saveCellResult(database, {
    ...cell,
    result:
      result === 'found'
        ? { status: 'found', value, endpointId: firstEndpointId }
        : { status: result },
  });
}

export async function openRun(
  database: Database,
  run: Run,
  { limit = 25, openRowIds = [] }: { limit?: number; openRowIds?: readonly string[] } = {},
) {
  await beginRun(database, run);
  return takeRows(database, { ...run, openRowIds, limit, at });
}

export async function setLeadLimit(
  database: Database,
  workspaceId: string,
  defaultLeadLimitMicros: number | null,
) {
  await database
    .update(workspaces)
    .set({ defaultLeadLimitMicros })
    .where(eq(workspaces.id, workspaceId));
}

export async function makeLive(database: Database, sheetId: string) {
  await database
    .update(sheets)
    .set({
      isLive: true,
      source: 'leads',
      rules: { kind: 'group', id: 'all', match: 'all', rules: [] },
    })
    .where(eq(sheets.id, sheetId));
}
