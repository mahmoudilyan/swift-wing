import { getAuth } from '@clerk/fastify';
import multipart from '@fastify/multipart';
import {
  createSheet,
  ensureWorkspace,
  findImportPage,
  findSheetPage,
  importSheet,
  listSheets,
} from '@swift-wing/database';
import type { Database } from '@swift-wing/database';
import { maximumFileSize, nameSchema, pageSize } from '@swift-wing/shared';
import type { ImportPreview } from '@swift-wing/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { readCsv } from '../imports/read-csv.ts';
import { readImportForm, readPreviewForm } from '../imports/read-import-form.ts';

const previewRowCount = 10;
const newSheetSchema = z.object({ name: nameSchema });
const pageSchema = z.object({ page: z.coerce.number().int().min(1).max(1_000_000).catch(1) });
const parametersSchema = z.object({ sheetId: z.uuid() });

type SheetRouteOptions = {
  database: Database;
  monthlyAllowanceMicros: number | null;
};

class HttpError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

function readPageRequest(request: FastifyRequest) {
  const parameters = parametersSchema.safeParse(request.params);
  if (!parameters.success) {
    throw new HttpError(404, 'This table does not exist.');
  }
  return { ...parameters.data, ...pageSchema.parse(request.query), pageSize };
}

function requireFound<Value>(value: Value | undefined) {
  if (value === undefined) {
    throw new HttpError(404, 'This table does not exist.');
  }
  return value;
}

function readForm(request: FastifyRequest) {
  if (!request.isMultipart()) {
    throw new HttpError(415, 'Send the file as form data.');
  }
  return request.formData();
}

async function readFile(file: File) {
  return readCsv(new Uint8Array(await file.arrayBuffer()));
}

export async function registerSheetRoutes(
  server: FastifyInstance,
  { database, monthlyAllowanceMicros }: SheetRouteOptions,
) {
  await server.register(multipart, {
    attachFieldsToBody: true,
    limits: { fields: 2, files: 1, fileSize: maximumFileSize },
  });

  function requireWorkspace(request: FastifyRequest) {
    const { orgId } = getAuth(request);
    if (!orgId) {
      throw new HttpError(403, 'Choose an organization first.');
    }
    return ensureWorkspace(database, { clerkOrganizationId: orgId, monthlyAllowanceMicros });
  }

  server.get('/sheets', async (request) => listSheets(database, await requireWorkspace(request)));

  server.post('/sheets', async (request, reply) => {
    const { name } = newSheetSchema.parse(request.body);
    const workspaceId = await requireWorkspace(request);
    reply.code(201);
    return { id: await createSheet(database, { workspaceId, name }) };
  });

  server.get('/sheets/:sheetId', async (request) => {
    const page = readPageRequest(request);
    const workspaceId = await requireWorkspace(request);
    return requireFound(await findSheetPage(database, { ...page, workspaceId }));
  });

  server.get('/sheets/:sheetId/import', async (request) => {
    const page = readPageRequest(request);
    const workspaceId = await requireWorkspace(request);
    return requireFound(await findImportPage(database, { ...page, workspaceId }));
  });

  server.post('/sheets/imports/preview', async (request): Promise<ImportPreview> => {
    const { file } = readPreviewForm(await readForm(request));
    const { columns, rows } = await readFile(file);
    const rejectedCount = rows.filter(({ reason }) => reason !== null).length;
    return {
      columns,
      rows: rows.slice(0, previewRowCount),
      importableCount: rows.length - rejectedCount,
      rejectedCount,
    };
  });

  server.post('/sheets/imports', async (request, reply) => {
    const { file, name, columns } = readImportForm(await readForm(request));
    const workspaceId = await requireWorkspace(request);
    const content = await readFile(file);
    if (columns.some(({ index }) => index >= content.columns.length)) {
      throw new HttpError(400, 'The file changed after the preview. Choose it again.');
    }
    const id = await importSheet(database, {
      workspaceId,
      name,
      fileName: file.name,
      columns: columns.map((column) => column.name),
      rows: content.rows
        .filter(({ reason }) => reason === null)
        .map(({ values }) => columns.map(({ index }) => values[index] ?? '')),
      rejections: content.rows.flatMap(({ lineNumber, reason }) =>
        reason === null ? [] : [{ lineNumber, reason }],
      ),
    });
    reply.code(201);
    return { id };
  });
}
