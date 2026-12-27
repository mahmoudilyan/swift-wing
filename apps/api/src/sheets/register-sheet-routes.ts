import { findSheetPage } from '@swift-wing/database';
import { pageSize } from '@swift-wing/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { HttpError } from '../http-error.ts';
import type { WorkspaceRouteOptions } from '../require-workspace.ts';

const pageSchema = z.object({ page: z.coerce.number().int().min(1).max(1_000_000).catch(1) });
const parametersSchema = z.object({ sheetId: z.uuid() });

export function registerSheetRoutes(
  server: FastifyInstance,
  { database, requireWorkspace }: WorkspaceRouteOptions,
) {
  server.get('/sheets/:sheetId', async (request) => {
    const { data } = parametersSchema.safeParse(request.params);
    const workspaceId = await requireWorkspace(request);
    const { page } = pageSchema.parse(request.query);
    const sheet =
      data === undefined
        ? undefined
        : await findSheetPage(database, { ...data, page, pageSize, workspaceId });
    if (sheet === undefined) {
      throw new HttpError(404, 'This table does not exist.');
    }
    return sheet;
  });
}
