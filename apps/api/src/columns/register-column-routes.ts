import {
  countLeftOutSources,
  deleteColumn,
  ensureEnrichmentColumn,
  estimateRun,
  findDefaultLimits,
  findEnrichedOutput,
  listLiveColumns,
  listNeededInputs,
  mostForOneLead,
  mostWithoutAnswer,
  renameColumn,
} from '@swift-wing/database';
import {
  columnFieldLabels,
  columnNameSchema,
  columnOutputs,
  estimateRequestSchema,
  findColumnOfOutput,
  findOutputField,
  inputChoices,
  newEnrichmentColumnSchema,
  newRunSchema,
} from '@swift-wing/shared';
import type { DeletedColumn, EnrichmentOptions, RunEstimate } from '@swift-wing/shared';
import { signalRun } from '@swift-wing/workflows/client';
import type { FastifyInstance } from 'fastify';
import { HttpError } from '../http-error.ts';
import {
  noColumn,
  noList,
  readColumnId,
  readListRequest,
  readUsage,
  refuseLiveList,
  requireEditableList,
  requireFound,
  selectionBodyLimit,
} from '../leads/list-request.ts';
import type { AreaOptions } from '../leads/list-request.ts';
import { requireLookups, startRunOn } from '../runs/start-column-run.ts';

function registerCreateRoutes(server: FastifyInstance, options: AreaOptions) {
  const { database } = options;

  server.get(
    '/lists/:listId/enrichment-options',
    async (request, reply): Promise<EnrichmentOptions> => {
      const list = await readListRequest(options, request);
      await requireEditableList(database, list);
      const [columns, { leadMicros }] = await Promise.all([
        listLiveColumns(database, list.sheetId),
        findDefaultLimits(database, list.workspaceId),
      ]);
      reply.header('cache-control', 'no-store');
      return {
        options: columnOutputs.map((output) => ({
          output,
          isTaken: findColumnOfOutput(columns, output)?.kind === 'waterfall',
          maximumMicros: mostForOneLead(output, leadMicros),
          withoutAnswerMicros: mostWithoutAnswer(output, leadMicros),
          leftOutCount: countLeftOutSources(output, leadMicros),
          inputs: [...listNeededInputs(output)],
        })),
        columns: columns.map(({ field, id, name }) => ({ id, name, field })),
      };
    },
  );

  server.post(
    '/lists/:listId/enrichment-columns',
    async (request, reply): Promise<{ columnId: string }> => {
      const list = await readListRequest(options, request);
      const { inputs, output } = newEnrichmentColumnSchema.parse(request.body);
      const result = await ensureEnrichmentColumn(database, {
        ...list,
        output,
        inputs: inputChoices.flatMap((name) => {
          const columnId = inputs[name];
          return columnId === undefined ? [] : [{ name, columnId }];
        }),
      });
      switch (result.status) {
        case 'added':
          reply.code(201);
          return { columnId: result.columnId };
        case 'exists':
          throw new HttpError(
            409,
            `${columnFieldLabels[findOutputField(output)]} was just added by somebody else.`,
            { code: 'output_taken' },
          );
        case 'input_not_found':
          throw new HttpError(400, 'Choose the columns to look up with again.', {
            code: 'input_not_found',
          });
        case 'live_list':
          return refuseLiveList();
        case 'not_found':
          throw new HttpError(404, noList);
      }
    },
  );
}

function registerChangeRoutes(server: FastifyInstance, options: AreaOptions) {
  const { database, signalWithStart } = options;

  server.patch('/lists/:listId/columns/:columnId', async (request): Promise<{ name: string }> => {
    const columnId = readColumnId(request);
    const list = await readListRequest(options, request);
    const { name } = columnNameSchema.parse(request.body);
    switch (await renameColumn(database, { ...list, columnId, name })) {
      case 'renamed':
        return { name };
      case 'name_taken':
        throw new HttpError(409, 'Another column already has this name.', { code: 'name_taken' });
      case 'live_list':
        return refuseLiveList();
      case 'not_found':
        throw new HttpError(404, noColumn);
    }
  });

  server.delete('/lists/:listId/columns/:columnId', async (request): Promise<DeletedColumn> => {
    const columnId = readColumnId(request);
    const list = await readListRequest(options, request);
    const result = await deleteColumn(database, { ...list, columnId });
    switch (result.status) {
      case 'deleted':
        for (const runId of result.endedRunIds) {
          await signalRun(signalWithStart, { workspaceId: list.workspaceId, runId });
        }
        return { deletedDateCount: result.deletedDateCount };
      case 'in_use': {
        const { columnName, readerName } = result;
        throw new HttpError(
          409,
          `${columnName} is used to look up ${readerName}. Delete ${readerName} first.`,
          { code: 'column_in_use' },
        );
      }
      case 'live_list':
        return refuseLiveList();
      case 'not_found':
        throw new HttpError(404, noColumn);
    }
  });
}

export function registerColumnRoutes(server: FastifyInstance, options: AreaOptions) {
  const { database } = options;
  registerCreateRoutes(server, options);
  registerChangeRoutes(server, options);

  server.post(
    '/lists/:listId/columns/:columnId/estimate',
    { bodyLimit: selectionBodyLimit },
    async (request): Promise<RunEstimate> => {
      const columnId = readColumnId(request);
      const list = await readListRequest(options, request);
      const { include, selection } = estimateRequestSchema.parse(request.body);
      await requireEditableList(database, list);
      const output = requireFound(
        await findEnrichedOutput(database, { ...list, columnId }),
        noColumn,
      );
      await requireLookups(database);
      const [estimate, { leadMicros, runMicros }, usage] = await Promise.all([
        estimateRun(database, { ...list, columnId, selection, include }),
        findDefaultLimits(database, list.workspaceId),
        readUsage(database, list.workspaceId),
      ]);
      const perLeadMicros = mostForOneLead(output, leadMicros);
      return {
        ...estimate,
        perLeadMicros,
        withoutAnswerMicros: mostWithoutAnswer(output, leadMicros),
        mostMicros: perLeadMicros * estimate.runCount,
        defaultLimitMicros: runMicros,
        usage,
      };
    },
  );

  server.post(
    '/lists/:listId/columns/:columnId/runs',
    { bodyLimit: selectionBodyLimit },
    async (request, reply): Promise<{ runId: string }> => {
      const columnId = readColumnId(request);
      const list = await readListRequest(options, request);
      const body = newRunSchema.parse(request.body);
      await requireEditableList(database, list);
      const runId = await startRunOn(options, { ...list, ...body, columnId });
      reply.code(201);
      return { runId };
    },
  );
}
