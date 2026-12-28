import {
  findSignalHit,
  listTrackedSignals,
  markSignalsSeen,
  readSignalFeed,
} from '@swift-wing/database';
import {
  createTrackedSignalSchema,
  previewSignalSchema,
  signalFeedQuerySchema,
  signalPageSize,
  switchSignalSchema,
  trackedSignalInputSchema,
} from '@swift-wing/shared';
import type {
  SignalFeed,
  SignalHitDetail,
  SignalPreview,
  TrackedSignals,
} from '@swift-wing/shared';
import type { FastifyInstance } from 'fastify';
import type { AutomationOptions } from '../automations/automation-options.ts';
import { requireFound } from '../leads/list-request.ts';
import { requireUser } from '../require-workspace.ts';
import {
  addSignal,
  changeSignal,
  markWrong,
  readPreview,
  removeSignal,
  switchSignal,
} from './change-signal.ts';
import { noSignal, readChoices, readHitReference, readSignalReference } from './signal-options.ts';

function registerFeedRoutes(server: FastifyInstance, options: AutomationOptions) {
  const { access, database, requireWorkspace } = options;

  server.get('/signals', async (request, reply): Promise<SignalFeed> => {
    const workspaceId = await requireWorkspace(request);
    const { page, q: search, view: filters } = signalFeedQuerySchema.parse(request.query);
    reply.header('cache-control', 'no-store');
    return readSignalFeed(database, {
      ...{ workspaceId, userId: requireUser(request), search, filters, at: access.now() },
      limit: signalPageSize,
      offset: (page - 1) * signalPageSize,
    });
  });

  server.post('/signals/seen', async (request, reply) => {
    const workspaceId = await requireWorkspace(request);
    const viewer = { workspaceId, userId: requireUser(request) };
    await markSignalsSeen(database, { ...viewer, at: access.now() });
    return reply.code(204).send();
  });

  server.get('/signals/hits/:hitId', async (request, reply): Promise<SignalHitDetail> => {
    const reference = await readHitReference(options, request);
    const hit = await findSignalHit(database, { ...reference, userId: requireUser(request) });
    reply.header('cache-control', 'no-store');
    return requireFound(hit, noSignal);
  });

  server.post('/signals/hits/:hitId/wrong', async (request, reply) => {
    const reference = await readHitReference(options, request);
    await markWrong(options, { ...reference, userId: requireUser(request) });
    return reply.code(204).send();
  });
}

export function registerSignalRoutes(server: FastifyInstance, options: AutomationOptions) {
  const { access, database, requireWorkspace } = options;
  registerFeedRoutes(server, options);

  server.get('/signals/tracked', async (request, reply): Promise<TrackedSignals> => {
    const workspaceId = await requireWorkspace(request);
    reply.header('cache-control', 'no-store');
    return listTrackedSignals(database, { workspaceId, at: access.now() });
  });

  server.get('/signals/options', async (request, reply) => {
    const workspaceId = await requireWorkspace(request);
    reply.header('cache-control', 'no-store');
    return readChoices(options, workspaceId);
  });

  server.post('/signals/preview', async (request): Promise<SignalPreview> => {
    const workspaceId = await requireWorkspace(request);
    return readPreview(options, workspaceId, previewSignalSchema.parse(request.body));
  });

  server.post('/signals', async (request, reply) => {
    const owner = { workspaceId: await requireWorkspace(request), userId: requireUser(request) };
    const created = await addSignal(options, owner, createTrackedSignalSchema.parse(request.body));
    return reply.code(201).send(created);
  });

  server.patch('/signals/:signalId', async (request, reply) => {
    const reference = await readSignalReference(options, request);
    const owner = { ...reference, userId: requireUser(request) };
    await changeSignal(options, owner, trackedSignalInputSchema.parse(request.body));
    return reply.code(204).send();
  });

  server.post('/signals/:signalId/switch', async (request, reply) => {
    const reference = await readSignalReference(options, request);
    await switchSignal(options, reference, switchSignalSchema.parse(request.body).enabled);
    return reply.code(204).send();
  });

  server.delete('/signals/:signalId', async (request, reply) => {
    await removeSignal(options, await readSignalReference(options, request));
    return reply.code(204).send();
  });
}
