import { findListKind, findUsage } from '@swift-wing/database';
import type { Database } from '@swift-wing/database';
import type { Usage } from '@swift-wing/shared';
import type { SignalWithStart } from '@swift-wing/workflows/client';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { HttpError } from '../http-error.ts';
import type { RequireWorkspace } from '../require-workspace.ts';

export type AreaOptions = {
  database: Database;
  isEnrichmentAvailable: () => Promise<boolean>;
  requireWorkspace: RequireWorkspace;
  signalWithStart: SignalWithStart;
};

export const selectionBodyLimit = 3 * 1024 * 1024;

const listSchema = z.object({ listId: z.uuid() });
const rowSchema = z.object({ rowId: z.uuid() });
const columnSchema = z.object({ columnId: z.uuid() });

export function requireParameters<Schema extends z.ZodType>(
  schema: Schema,
  request: FastifyRequest,
  message: string,
): z.output<Schema> {
  const parameters = schema.safeParse(request.params);
  if (!parameters.success) {
    throw new HttpError(404, message);
  }
  return parameters.data;
}

export function requireFound<Value>(value: Value | undefined, message: string): Value {
  if (value === undefined) {
    throw new HttpError(404, message);
  }
  return value;
}

export const noList = 'This list does not exist.';
export const noLead = 'This lead does not exist.';
export const noColumn = 'This column does not exist.';

export async function readListRequest(
  { requireWorkspace }: Pick<AreaOptions, 'requireWorkspace'>,
  request: FastifyRequest,
) {
  const { listId } = requireParameters(listSchema, request, noList);
  return { workspaceId: await requireWorkspace(request), sheetId: listId };
}

export function readRowId(request: FastifyRequest) {
  return requireParameters(rowSchema, request, noLead).rowId;
}

export function readColumnId(request: FastifyRequest) {
  return requireParameters(columnSchema, request, noColumn).columnId;
}

export function refuseLiveList(): never {
  throw new HttpError(
    409,
    'This list keeps itself up to date. Add leads to the lists it is made from.',
    { code: 'live_list' },
  );
}

export async function requireEditableList(
  database: Database,
  list: { workspaceId: string; sheetId: string },
) {
  const found = requireFound(await findListKind(database, list), noList);
  return found.isLive ? refuseLiveList() : found;
}

export async function readUsage(database: Database, workspaceId: string): Promise<Usage> {
  const usage = await findUsage(database, { workspaceId, at: new Date() });
  return {
    spentMicros: usage?.spentMicros ?? 0,
    allowanceMicros: usage?.allowanceMicros ?? null,
  };
}
