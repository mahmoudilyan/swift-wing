import {
  findImportResult,
  findLeftOutRows,
  findList,
  importLeads,
  listColumns,
} from '@swift-wing/database';
import {
  findMappingProblems,
  guessColumns,
  leftOutColumn,
  readLeadField,
  shownRejections,
} from '@swift-wing/shared';
import type {
  ExistingColumn,
  ImportCheck,
  ImportColumn,
  ImportResult,
  LeftOutRows,
} from '@swift-wing/shared';
import { nudgeAutomations, signalLeadIndex } from '@swift-wing/workflows/client';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { HttpError } from '../http-error.ts';
import { describeRefusal, readListId, requireList } from '../lists/refusals.ts';
import type { ListRouteOptions } from '../lists/register-list-routes.ts';
import { chooseAgreement, describeColumns, listCompleteRows } from './choose-agreement.ts';
import { prepareRows } from './prepare-rows.ts';
import { readFile, readForm, readLeadImportForm, readPreviewForm } from './read-import-form.ts';

const longestExample = 200;
const parametersSchema = z.object({ importId: z.uuid().toLowerCase() });
const checkSchema = z.object({ listId: z.unknown().optional() });

function readImportId(parameters: unknown) {
  return requireList(parametersSchema.safeParse(parameters).data).importId;
}

function useFields(
  columns: readonly ImportColumn[],
  existingColumns: readonly ExistingColumn[],
): ImportColumn[] {
  return columns.map(({ index, target }) => {
    const field =
      target.kind === 'column'
        ? readLeadField(existingColumns.find(({ id }) => id === target.columnId)?.field ?? null)
        : null;
    return { index, target: field === null ? target : { kind: 'field', field } };
  });
}

function nameLeftOutFile(fileName: string) {
  return `${fileName.replace(/\.[^.]*$/, '')}-left-out.csv`;
}

function describeLeftOutRows({ fileName, columns, rows }: LeftOutRows): LeftOutRows {
  const width = rows.reduce((most, row) => Math.max(most, row.length - 1), columns.length);
  const pad = (values: readonly string[]) => [
    ...values,
    ...Array.from({ length: width - values.length }, () => ''),
  ];
  return {
    fileName: nameLeftOutFile(fileName),
    columns: [...pad(columns), leftOutColumn],
    rows: rows.map((row) => [...pad(row.slice(0, -1)), row.at(-1) ?? '']),
  };
}

export function registerImportRoutes(
  server: FastifyInstance,
  { database, requireWorkspace, signalWithStart }: ListRouteOptions,
) {
  async function findExistingColumns(workspaceId: string, listId: string) {
    const list = await findList(database, { workspaceId, sheetId: listId });
    return list === undefined
      ? undefined
      : { isLive: list.isLive, columns: await listColumns(database, listId) };
  }

  async function checkDestination(workspaceId: string, listId: unknown) {
    if (listId === undefined) {
      return [];
    }
    const { isLive, columns } = requireList(
      await findExistingColumns(workspaceId, readListId(listId)),
    );
    if (isLive) {
      throw describeRefusal({ status: 'live_list' });
    }
    return columns;
  }

  server.post('/imports/check', async (request): Promise<ImportCheck> => {
    const { listId } = checkSchema.parse(request.query);
    const { file } = readPreviewForm(await readForm(request));
    const existingColumns = await checkDestination(await requireWorkspace(request), listId);
    const content = await readFile(file);
    const { columns, rows } = content;
    const targets = guessColumns({
      headers: columns,
      rows: listCompleteRows(content),
      existingColumns,
    });
    const described = await describeColumns(
      content,
      columns.map((_, index) => ({ index })),
    );
    return {
      rowCount: rows.length,
      columns: described.map((column) => ({
        ...{ index: column.index, header: column.header, unclearDate: column.unclearDate },
        ...{ holdsAnswers: column.holdsAnswers, holdsDates: column.holdsDates },
        ...{ noCount: column.noCount, refusalCount: column.refusalCount },
        example: (rows[0]?.values[column.index] ?? '').slice(0, longestExample),
        target: targets[column.index] ?? null,
      })),
    };
  });

  server.post('/imports', async (request, reply) => {
    const { agreement, file, requestId, destination, columns } = readLeadImportForm(
      await readForm(request),
    );
    const workspaceId = await requireWorkspace(request);
    const content = await readFile(file);
    if (columns.some(({ index }) => index >= content.columns.length)) {
      throw new HttpError(400, 'The file changed after the check. Choose it again.');
    }
    const existing =
      'listId' in destination
        ? await findExistingColumns(workspaceId, destination.listId)
        : undefined;
    const existingColumns = existing?.columns ?? [];
    const answers = await chooseAgreement(content, {
      agreement,
      columns,
      existingColumns,
    });
    const chosen = useFields(
      columns.filter(({ index }) => !answers.leftOut.includes(index)),
      existingColumns,
    );
    if (findMappingProblems({ columns: chosen }).length > 0) {
      throw new HttpError(400, 'The request is not valid.');
    }
    const result = await importLeads(database, {
      workspaceId,
      requestId,
      destination,
      fileName: file.name,
      fileColumns: content.columns.filter((_, index) => !answers.leftOut.includes(index)),
      ...prepareRows(content, chosen, answers),
    });
    if (result.status !== 'imported') {
      throw describeRefusal(result);
    }
    await Promise.all([signalLeadIndex(signalWithStart), nudgeAutomations(signalWithStart)]);
    reply.code(201);
    return { id: result.importId };
  });

  server.get('/imports/:importId', async (request): Promise<ImportResult> => {
    const importId = readImportId(request.params);
    const workspaceId = await requireWorkspace(request);
    return requireList(
      await findImportResult(database, { workspaceId, importId, shownRejections }),
    );
  });

  server.get('/imports/:importId/left-out', async (request): Promise<LeftOutRows> => {
    const importId = readImportId(request.params);
    const workspaceId = await requireWorkspace(request);
    const found = requireList(await findLeftOutRows(database, { workspaceId, importId }));
    if (found === 'gone') {
      throw new HttpError(410, 'These rows can no longer be downloaded.');
    }
    return describeLeftOutRows(found);
  });
}
