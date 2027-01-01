import { listColumnSteps } from '@swift-wing/enrichment';
import type { EnrichmentInput } from '@swift-wing/enrichment';
import {
  columnFieldLabels,
  findColumnOfOutput,
  findOutputField,
  isAboutWebsite,
} from '@swift-wing/shared';
import type { ColumnField, ColumnOutput, InputChoice } from '@swift-wing/shared';
import { and, asc, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import {
  enrichedCells,
  sheetColumns,
  sheetRows,
  sheets,
  waterfallInputs,
  waterfallSteps,
  waterfallVersions,
  workspaces,
} from '../schema/index.ts';
import { listLiveColumns, liveRowsOf } from './lead-filters.ts';
import type { LiveColumn, SheetReference } from './lead-filters.ts';

type ChosenInput = { name: InputChoice; columnId: string };
type ColumnInput = { name: string; columnId: string };

export type NewEnrichmentColumn = SheetReference & {
  output: ColumnOutput;
  inputs: readonly ChosenInput[];
};

export type EnsuredColumn =
  | { status: 'added' | 'exists'; columnId: string }
  | { status: 'not_found' | 'live_list' | 'input_not_found' };

type SavedVersion = {
  id: string;
  number: number | null;
  columnId: string | null;
  output: ColumnOutput;
  rowLimitMicros: number | null;
};

type AddedInput = { name: EnrichmentInput; field: ColumnField };

const inputsAboutPeople: readonly AddedInput[] = [
  { name: 'domain', field: 'company_domain' },
  { name: 'linkedin_url', field: 'linkedin_url' },
];
const addedInputs: Partial<Record<ColumnOutput, readonly AddedInput[]>> = {
  work_email: inputsAboutPeople,
  phone_number: inputsAboutPeople,
  job_title: inputsAboutPeople,
  instagram_followers: [{ name: 'instagram', field: 'instagram' }],
  tiktok_followers: [{ name: 'tiktok', field: 'tiktok' }],
  google_rating: [
    { name: 'company', field: 'company' },
    { name: 'country', field: 'country' },
  ],
};

export async function lockSheet(
  transaction: Transaction,
  { sheetId, workspaceId }: SheetReference,
) {
  const [sheet] = await transaction
    .select({ id: sheets.id, isLive: sheets.isLive, nextColumnKey: sheets.nextColumnKey })
    .from(sheets)
    .where(
      and(eq(sheets.id, sheetId), eq(sheets.workspaceId, workspaceId), isNull(sheets.deletedAt)),
    )
    .for('update');
  return sheet;
}

function listNewestVersions(
  database: Pick<Database, 'selectDistinctOn'>,
  sheetId: string,
): Promise<SavedVersion[]> {
  return database
    .selectDistinctOn([waterfallVersions.columnId], {
      id: waterfallVersions.id,
      number: waterfallVersions.number,
      columnId: waterfallVersions.columnId,
      output: waterfallVersions.output,
      rowLimitMicros: waterfallVersions.rowLimitMicros,
    })
    .from(waterfallVersions)
    .innerJoin(
      sheetColumns,
      and(eq(sheetColumns.id, waterfallVersions.columnId), isNull(sheetColumns.deletedAt)),
    )
    .where(and(eq(waterfallVersions.sheetId, sheetId), isNotNull(waterfallVersions.columnId)))
    .orderBy(waterfallVersions.columnId, desc(waterfallVersions.number));
}

function listInputs(database: Pick<Database, 'select'>, versionId: string) {
  return database
    .select({ name: waterfallInputs.name, columnId: waterfallInputs.columnId })
    .from(waterfallInputs)
    .where(eq(waterfallInputs.versionId, versionId))
    .orderBy(asc(waterfallInputs.name));
}

export async function listReaders(transaction: Transaction, sheetId: string) {
  const versions = await listNewestVersions(transaction, sheetId);
  const readers = new Map<string, readonly string[]>();
  for (const { columnId, id } of versions) {
    if (columnId !== null) {
      const inputs = await listInputs(transaction, id);
      readers.set(
        columnId,
        inputs.map((input) => input.columnId),
      );
    }
  }
  return readers;
}

function dependsOn(
  readers: ReadonlyMap<string, readonly string[]>,
  from: string,
  target: string,
  seen: ReadonlySet<string> = new Set(),
): boolean {
  if (from === target) {
    return true;
  }
  const next = new Set([...seen, from]);
  return (readers.get(from) ?? []).some(
    (columnId) => !next.has(columnId) && dependsOn(readers, columnId, target, next),
  );
}

export function completeInputs(
  chosen: readonly ColumnInput[],
  {
    columnId,
    columns,
    output,
    readers,
  }: {
    columnId: string;
    columns: readonly LiveColumn[];
    output: ColumnOutput;
    readers: ReadonlyMap<string, readonly string[]>;
  },
): ColumnInput[] {
  const nameColumnId = chosen.find(({ name }) => name === 'name')?.columnId;
  const isFounder = columns.some(
    ({ field, id }) => id === nameColumnId && field === 'founder_name',
  );
  const added = (addedInputs[output] ?? []).flatMap(({ field, name }) => {
    const wanted = isFounder && field === 'linkedin_url' ? 'founder_linkedin' : field;
    const column = columns.find((candidate) => candidate.field === wanted);
    return column === undefined || dependsOn(readers, column.id, columnId)
      ? []
      : [{ name, columnId: column.id }];
  });
  return [...chosen, ...added];
}

function listCatalogSteps(output: ColumnOutput) {
  return listColumnSteps(output).map(
    ({ endpointId, priceMicros, priceWithoutAnswerMicros = 0 }, index) => ({
      position: index + 1,
      endpointId,
      priceMicros,
      chargeBasis: priceWithoutAnswerMicros > 0 ? ('lookup' as const) : ('result' as const),
    }),
  );
}

export async function insertVersion(
  transaction: Transaction,
  version: {
    sheetId: string;
    columnId: string | null;
    number: number | null;
    output: ColumnOutput;
    rowLimitMicros: number | null;
  },
  inputs: readonly ColumnInput[],
) {
  const { sheetId } = version;
  const [saved] = await transaction
    .insert(waterfallVersions)
    .values(version)
    .returning({ id: waterfallVersions.id });
  if (saved === undefined) {
    throw new Error('The waterfall was not saved');
  }
  const versionId = saved.id;
  if (inputs.length > 0) {
    await transaction
      .insert(waterfallInputs)
      .values(inputs.map((input) => ({ ...input, sheetId, versionId })));
  }
  await transaction
    .insert(waterfallSteps)
    .values(listCatalogSteps(version.output).map((step) => ({ ...step, versionId })));
  return versionId;
}

export async function findLeadLimit(transaction: Transaction, workspaceId: string) {
  const [workspace] = await transaction
    .select({ micros: workspaces.defaultLeadLimitMicros })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId));
  return workspace?.micros ?? null;
}

function findFreeName(wanted: string, columns: readonly LiveColumn[]) {
  const taken = new Set(columns.map(({ name }) => name.trim().toLowerCase()));
  let name = wanted;
  for (let suffix = 2; taken.has(name.toLowerCase()); suffix += 1) {
    name = `${wanted} ${String(suffix)}`;
  }
  return name;
}

async function insertColumn(
  transaction: Transaction,
  {
    columns,
    key,
    output,
    sheetId,
  }: {
    columns: readonly LiveColumn[];
    key: number;
    output: ColumnOutput;
    sheetId: string;
  },
) {
  const field = findOutputField(output);
  const [created] = await transaction
    .insert(sheetColumns)
    .values({
      sheetId,
      key,
      field,
      kind: 'waterfall',
      name: findFreeName(columnFieldLabels[field], columns),
      position: sql`(select coalesce(max(position), 0) + 1 from sheet_columns where sheet_id = ${sheetId})`,
    })
    .returning({ id: sheetColumns.id });
  if (created === undefined) {
    throw new Error('The column was not created');
  }
  await transaction
    .update(sheets)
    .set({ nextColumnKey: key + 1 })
    .where(eq(sheets.id, sheetId));
  return created.id;
}

async function convertColumn(
  transaction: Transaction,
  { output, sheetId }: Pick<NewEnrichmentColumn, 'output' | 'sheetId'>,
  { id, key }: LiveColumn,
) {
  await transaction
    .update(sheetColumns)
    .set({ kind: 'waterfall', field: findOutputField(output) })
    .where(eq(sheetColumns.id, id));
  await transaction.insert(enrichedCells).select(
    transaction
      .select({
        sheetId: sheetRows.sheetId,
        rowId: sheetRows.id,
        columnId: sql`${id}::uuid`.as('column_id'),
        status: sql`'found'::cell_status`.as('status'),
        runId: sql`null::uuid`.as('run_id'),
        valueRunId: sql`null::uuid`.as('value_run_id'),
        valueEndpointId: sql`null::text`.as('value_endpoint_id'),
        editedAt: sql`clock_timestamp()`.as('edited_at'),
        updatedAt: sql`clock_timestamp()`.as('updated_at'),
      })
      .from(sheetRows)
      .where(
        and(
          liveRowsOf(sheetId),
          sql`btrim(coalesce(${sheetRows.values} ->> ${String(key)}, '')) <> ''`,
        ),
      ),
  );
  return id;
}

export function listNeededInputs(output: ColumnOutput): readonly InputChoice[] {
  if (isAboutWebsite(output)) {
    return ['domain'];
  }
  if (output === 'personal_email') {
    return ['linkedin_url'];
  }
  return output === 'company_domain' ? ['company'] : ['name', 'company'];
}

function hasUsableInputs(
  { inputs, output }: NewEnrichmentColumn,
  {
    columns,
    readers,
    target,
  }: {
    columns: readonly LiveColumn[];
    readers: ReadonlyMap<string, readonly string[]>;
    target: LiveColumn | undefined;
  },
) {
  return listNeededInputs(output).every((name) => {
    const columnId = inputs.find((input) => input.name === name)?.columnId;
    return (
      columnId !== undefined &&
      columns.some(({ id }) => id === columnId) &&
      (target === undefined || !dependsOn(readers, columnId, target.id))
    );
  });
}

export function ensureEnrichmentColumn(
  database: Database | Transaction,
  request: NewEnrichmentColumn,
): Promise<EnsuredColumn> {
  const { output, sheetId, workspaceId } = request;
  return database.transaction(async (transaction): Promise<EnsuredColumn> => {
    const sheet = await lockSheet(transaction, request);
    if (sheet === undefined) {
      return { status: 'not_found' };
    }
    const columns = await listLiveColumns(transaction, sheetId);
    const target = findColumnOfOutput(columns, output);
    if (target?.kind === 'waterfall') {
      return { status: 'exists', columnId: target.id };
    }
    if (sheet.isLive) {
      return { status: 'live_list' };
    }
    const readers = await listReaders(transaction, sheetId);
    if (!hasUsableInputs(request, { columns, readers, target })) {
      return { status: 'input_not_found' };
    }
    const columnId =
      target === undefined
        ? await insertColumn(transaction, { columns, output, sheetId, key: sheet.nextColumnKey })
        : await convertColumn(transaction, request, target);
    const needed = listNeededInputs(output);
    const chosen = request.inputs.filter(({ name }) => needed.includes(name));
    await insertVersion(
      transaction,
      {
        sheetId,
        columnId,
        output,
        number: await findNextNumber(transaction, columnId),
        rowLimitMicros: await findLeadLimit(transaction, workspaceId),
      },
      completeInputs(chosen, { columnId, columns, output, readers }),
    );
    return { status: 'added', columnId };
  });
}

async function findNextNumber(transaction: Transaction, columnId: string) {
  const [latest] = await transaction
    .select({ number: sql`coalesce(max(${waterfallVersions.number}), 0)`.mapWith(Number) })
    .from(waterfallVersions)
    .where(eq(waterfallVersions.columnId, columnId));
  return (latest?.number ?? 0) + 1;
}

function listSavedSteps(transaction: Transaction, versionId: string) {
  return transaction
    .select({
      position: waterfallSteps.position,
      endpointId: waterfallSteps.endpointId,
      priceMicros: waterfallSteps.priceMicros,
      enabled: waterfallSteps.enabled,
    })
    .from(waterfallSteps)
    .where(eq(waterfallSteps.versionId, versionId))
    .orderBy(asc(waterfallSteps.position));
}

async function isUnchanged(
  transaction: Transaction,
  current: SavedVersion,
  { inputs, rowLimitMicros }: { inputs: readonly ColumnInput[]; rowLimitMicros: number | null },
) {
  const describe = (parts: { inputs: readonly ColumnInput[]; steps: readonly object[] }) =>
    JSON.stringify([
      parts.inputs.map(({ columnId, name }) => `${name} ${columnId}`).sort(),
      parts.steps,
    ]);
  const steps = listCatalogSteps(current.output).map(({ endpointId, position, priceMicros }) => ({
    position,
    endpointId,
    priceMicros,
    enabled: true,
  }));
  const saved = {
    inputs: await listInputs(transaction, current.id),
    steps: await listSavedSteps(transaction, current.id),
  };
  return (
    current.rowLimitMicros === rowLimitMicros && describe(saved) === describe({ inputs, steps })
  );
}

export function saveWaterfallVersion(
  database: Database | Transaction,
  { columnId, ...reference }: SheetReference & { columnId: string },
): Promise<{ versionId: string; columnName: string; output: ColumnOutput } | undefined> {
  const { sheetId, workspaceId } = reference;
  return database.transaction(async (transaction) => {
    if ((await lockSheet(transaction, reference)) === undefined) {
      return undefined;
    }
    const columns = await listLiveColumns(transaction, sheetId);
    const column = columns.find(({ id }) => id === columnId);
    const versions = await listNewestVersions(transaction, sheetId);
    const current = versions.find((version) => version.columnId === columnId);
    if (column === undefined || current === undefined) {
      return undefined;
    }
    const { output } = current;
    const savedInputs = await listInputs(transaction, current.id);
    const chosen = savedInputs.filter(
      (input) =>
        !(addedInputs[output] ?? []).some(({ name }) => name === input.name) &&
        columns.some(({ id }) => id === input.columnId),
    );
    const readers = await listReaders(transaction, sheetId);
    const inputs = completeInputs(chosen, { columnId, columns, output, readers });
    const rowLimitMicros = await findLeadLimit(transaction, workspaceId);
    const versionId = (await isUnchanged(transaction, current, { inputs, rowLimitMicros }))
      ? current.id
      : await insertVersion(
          transaction,
          {
            sheetId,
            columnId,
            output,
            rowLimitMicros,
            number: (current.number ?? 0) + 1,
          },
          inputs,
        );
    return { versionId, columnName: column.name, output };
  });
}
