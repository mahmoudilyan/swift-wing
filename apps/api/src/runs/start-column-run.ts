import { readDataSource, startColumnRun } from '@swift-wing/database';
import type { Database, RunScope } from '@swift-wing/database';
import { signalRun } from '@swift-wing/workflows/client';
import { HttpError } from '../http-error.ts';
import { noColumn, refuseLiveList } from '../leads/list-request.ts';
import type { AreaOptions } from '../leads/list-request.ts';

const refusals = {
  no_rows: 'Every lead here already has an answer or is in a run.',
  cells_in_use: 'Some of these leads are already in a run.',
  input_in_use: 'Another run is still filling a column this one reads. Wait for it to finish.',
} as const;

export function refuseRun(code: keyof typeof refusals): never {
  throw new HttpError(409, refusals[code], { code });
}

export async function requireLookups(database: Database) {
  const source = await readDataSource(database);
  if (source === null || source.mode === 'off') {
    throw new HttpError(503, 'Looking up values is not set up on this server.', {
      code: 'lookups_not_set_up',
    });
  }
}

export async function startRunOn(
  {
    database,
    isEnrichmentAvailable,
    signalWithStart,
  }: Pick<AreaOptions, 'database' | 'isEnrichmentAvailable' | 'signalWithStart'>,
  request: RunScope & { limitMicros: number | null },
): Promise<string> {
  await requireLookups(database);
  if (!(await isEnrichmentAvailable())) {
    throw new HttpError(503, 'Enrichment is not running on this server.', {
      code: 'enrichment_unavailable',
    });
  }
  const result = await startColumnRun(database, request);
  switch (result.status) {
    case 'started':
      await signalRun(signalWithStart, {
        workspaceId: request.workspaceId,
        runId: result.runId,
      });
      return result.runId;
    case 'not_found':
      throw new HttpError(404, noColumn);
    case 'live_list':
      return refuseLiveList();
    case 'limit_required':
      throw new HttpError(400, 'Set a spending limit for this run.', { code: 'limit_required' });
    default:
      return refuseRun(result.status);
  }
}
