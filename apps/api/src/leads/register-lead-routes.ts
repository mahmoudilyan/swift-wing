import { Readable } from 'node:stream';
import {
  deleteLeads,
  editCell,
  findLead,
  findListHead,
  findListKind,
  listLeads,
  listLeadsById,
  listLiveColumns,
  readDataSource,
  streamLeads,
} from '@swift-wing/database';
import {
  cellEditSchema,
  leadPageSize,
  maximumLiveRows,
  readLeadView,
  selectionRequestSchema,
} from '@swift-wing/shared';
import type { EditedLead, LeadDetail, LeadPage, ListHead, LiveLeads } from '@swift-wing/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { HttpError } from '../http-error.ts';
import {
  noColumn,
  noLead,
  noList,
  readColumnId,
  readListRequest,
  readRowId,
  readUsage,
  requireEditableList,
  requireFound,
  selectionBodyLimit,
} from './list-request.ts';
import type { AreaOptions } from './list-request.ts';
import { describeAttachment, writeCsv } from './write-csv.ts';

const pageSchema = z.object({
  offset: z.coerce.number().int().min(0).max(100_000_000).default(0),
  limit: z.coerce.number().int().min(1).max(leadPageSize).default(leadPageSize),
});
const liveSchema = z.object({
  rows: z
    .string()
    .default('')
    .transform((text) => text.split(',').filter((id) => id !== ''))
    .pipe(z.array(z.uuid()).max(maximumLiveRows)),
});

function readView(request: FastifyRequest) {
  const view = readLeadView(new URL(request.url, 'http://api.localhost').searchParams);
  if (!view.success) {
    throw new HttpError(400, 'The request is not valid.');
  }
  return view.data;
}

function keepFresh(reply: FastifyReply) {
  reply.header('cache-control', 'no-store');
}

function registerReadRoutes(server: FastifyInstance, options: AreaOptions) {
  const { database, isEnrichmentAvailable } = options;

  server.get('/lists/:listId', async (request, reply): Promise<ListHead> => {
    const list = await readListRequest(options, request);
    const [head, usage, isAvailable] = await Promise.all([
      findListHead(database, list),
      readUsage(database, list.workspaceId),
      isEnrichmentAvailable(),
    ]);
    keepFresh(reply);
    return { ...requireFound(head, noList), usage, isEnrichmentAvailable: isAvailable };
  });

  server.get('/lists/:listId/rows', async (request, reply): Promise<LeadPage> => {
    const list = await readListRequest(options, request);
    const page = pageSchema.parse(request.query);
    const view = readView(request);
    keepFresh(reply);
    return requireFound(await listLeads(database, { ...list, ...page, view }), noList);
  });

  server.get('/lists/:listId/live', async (request, reply): Promise<LiveLeads> => {
    const list = await readListRequest(options, request);
    const { rows: rowIds } = liveSchema.parse(request.query);
    const [found, usage, leads] = await Promise.all([
      findListHead(database, list),
      readUsage(database, list.workspaceId),
      listLeadsById(database, { ...list, rowIds }),
    ]);
    const { build, columns, leadCount, runBar, signalLeadCount } = requireFound(found, noList);
    keepFresh(reply);
    return { leadCount, signalLeadCount, build, leads, columns, runBar, usage };
  });

  server.get('/lists/:listId/rows/:rowId', async (request, reply): Promise<LeadDetail> => {
    const rowId = readRowId(request);
    const list = await readListRequest(options, request);
    keepFresh(reply);
    return requireFound(await findLead(database, { ...list, rowId }), noLead);
  });
}

export function registerLeadRoutes(server: FastifyInstance, options: AreaOptions) {
  const { database } = options;
  registerReadRoutes(server, options);

  server.patch(
    '/lists/:listId/rows/:rowId/cells/:columnId',
    async (request): Promise<EditedLead> => {
      const [rowId, columnId] = [readRowId(request), readColumnId(request)];
      const list = await readListRequest(options, request);
      const { value } = cellEditSchema.parse(request.body);
      await requireEditableList(database, list);
      const readLead = async () => {
        const [lead] = await listLeadsById(database, { ...list, rowIds: [rowId] });
        return requireFound(lead, noLead);
      };
      await readLead();
      const result = await editCell(database, {
        workspaceId: list.workspaceId,
        rowId,
        columnId,
        value: value === '' ? null : value,
      });
      switch (result.status) {
        case 'saved':
          return { lead: await readLead(), isDateDeleted: result.isDateDeleted };
        case 'not_a_date':
          throw new HttpError(400, 'Enter a day that is not in the future, like 2026-04-03.', {
            code: 'not_a_date',
          });
        case 'not_found':
          throw new HttpError(404, noColumn);
      }
    },
  );

  server.post(
    '/lists/:listId/rows/delete',
    { bodyLimit: selectionBodyLimit },
    async (request): Promise<{ deletedCount: number }> => {
      const list = await readListRequest(options, request);
      const { selection } = selectionRequestSchema.parse(request.body);
      await requireEditableList(database, list);
      return { deletedCount: await deleteLeads(database, { ...list, selection }) };
    },
  );

  server.post(
    '/lists/:listId/export',
    { bodyLimit: selectionBodyLimit },
    async (request, reply) => {
      const list = await readListRequest(options, request);
      const { selection } = selectionRequestSchema.parse(request.body);
      const head = requireFound(await findListKind(database, list), noList);
      const [columns, source] = await Promise.all([
        listLiveColumns(database, list.sheetId),
        readDataSource(database),
      ]);
      const isSample = source?.dataKind === 'sample';
      reply
        .type('text/csv; charset=utf-8')
        .header('cache-control', 'no-store')
        .header('content-disposition', describeAttachment(head.name, { isSample }));
      return Readable.from(writeCsv(columns, streamLeads(database, { ...list, selection })));
    },
  );
}
