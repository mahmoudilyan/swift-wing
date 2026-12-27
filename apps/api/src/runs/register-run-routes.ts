import {
  findDefaultLimits,
  listEnrichedCells,
  listRuns,
  retryFailedCells,
} from '@swift-wing/database';
import type { RetryRequest, RunReference } from '@swift-wing/database';
import { pageSize, raiseLimitSchema, retryRequestSchema } from '@swift-wing/shared';
import type { RunPage, RunRecord } from '@swift-wing/shared';
import { signalRun } from '@swift-wing/workflows/client';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { HttpError } from '../http-error.ts';
import {
  noLead,
  readColumnId,
  readListRequest,
  readRowId,
  requireEditableList,
  requireParameters,
} from '../leads/list-request.ts';
import type { AreaOptions } from '../leads/list-request.ts';
import { applyRunAction, noRun, raiseLimit, requireRun, runActions } from './control-run.ts';
import { refuseRun, startRunOn } from './start-column-run.ts';

const runSchema = z.object({ runId: z.uuid() });
const pageSchema = z.object({ page: z.coerce.number().int().min(1).max(1_000_000).catch(1) });
const actionNames = ['pause', 'resume', 'end'] as const;

async function readRunRequest(options: AreaOptions, request: FastifyRequest) {
  const { runId } = requireParameters(runSchema, request, noRun);
  return { workspaceId: await options.requireWorkspace(request), runId };
}

async function retryCells(options: AreaOptions, request: RetryRequest): Promise<RunReference> {
  const { database, signalWithStart } = options;
  const { runId, workspaceId } = request;
  const result = await retryFailedCells(database, request);
  switch (result.status) {
    case 'retrying':
      await signalRun(signalWithStart, request);
      return { workspaceId, runId };
    case 'nothing_failed':
      return { workspaceId, runId };
    case 'may_charge_again':
      throw new HttpError(409, 'Some of these lookups may already have been charged.', {
        code: 'may_charge_again',
        count: result.count,
      });
    case 'run_stopping':
      throw new HttpError(409, 'The run is stopping. Try again in a moment.', {
        code: 'run_stopping',
      });
    case 'run_ended': {
      const { columnId, rowIds, sheetId } = result;
      const { runMicros } = await findDefaultLimits(database, workspaceId);
      const startedId = await startRunOn(options, {
        workspaceId,
        sheetId,
        columnId,
        selection: { kind: 'rows', rowIds },
        include: { failed: true, notFound: false, found: false, typed: false },
        limitMicros: runMicros,
      });
      return { workspaceId, runId: startedId };
    }
    case 'not_found':
      throw new HttpError(404, noRun);
    default:
      return refuseRun(result.status);
  }
}

function registerControlRoutes(server: FastifyInstance, options: AreaOptions) {
  const { database, signalWithStart } = options;

  for (const name of actionNames) {
    server.post(`/runs/:runId/${name}`, async (request): Promise<RunRecord> => {
      const run = await readRunRequest(options, request);
      await requireRun(database, run);
      await applyRunAction(database, run, runActions[name]);
      await signalRun(signalWithStart, run);
      return requireRun(database, run);
    });
  }

  server.post('/runs/:runId/raise-limit', async (request): Promise<RunRecord> => {
    const run = await readRunRequest(options, request);
    const { limitMicros } = raiseLimitSchema.parse(request.body);
    await raiseLimit(database, run, limitMicros);
    await signalRun(signalWithStart, run);
    return requireRun(database, run);
  });

  server.post('/runs/:runId/retry', async (request): Promise<RunRecord> => {
    const run = await readRunRequest(options, request);
    const { acceptRepeatCharge } = retryRequestSchema.parse(request.body);
    await requireRun(database, run);
    return requireRun(database, await retryCells(options, { ...run, acceptRepeatCharge }));
  });
}

export function registerRunRoutes(server: FastifyInstance, options: AreaOptions) {
  const { database } = options;
  registerControlRoutes(server, options);

  server.get('/runs', async (request, reply): Promise<RunPage> => {
    const workspaceId = await options.requireWorkspace(request);
    const { page } = pageSchema.parse(request.query);
    reply.header('cache-control', 'no-store');
    return listRuns(database, { workspaceId, page, pageSize });
  });

  server.get('/runs/:runId', async (request, reply): Promise<RunRecord> => {
    const run = await readRunRequest(options, request);
    reply.header('cache-control', 'no-store');
    return requireRun(database, run);
  });

  server.post(
    '/lists/:listId/rows/:rowId/cells/:columnId/retry',
    async (request): Promise<{ runId: string }> => {
      const [rowId, columnId] = [readRowId(request), readColumnId(request)];
      const list = await readListRequest(options, request);
      const { acceptRepeatCharge } = retryRequestSchema.parse(request.body);
      await requireEditableList(database, list);
      const cells = await listEnrichedCells(database, { ...list, rowIds: [rowId] });
      const runId = cells.find((cell) => cell.columnId === columnId)?.runId ?? null;
      if (runId === null) {
        throw new HttpError(404, noLead);
      }
      const { workspaceId } = list;
      const retried = await retryCells(options, {
        workspaceId,
        runId,
        rowIds: [rowId],
        acceptRepeatCharge,
      });
      return { runId: retried.runId };
    },
  );
}
