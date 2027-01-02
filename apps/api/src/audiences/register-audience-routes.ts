import {
  deleteAudience,
  findAudience,
  findAudienceState,
  listAudienceLists,
  listAudienceNames,
  listAudiences,
  listAudienceSyncs,
  pauseAudience,
  readCompanyCountries,
  repeatRemovals,
  resumeAudience,
} from '@swift-wing/database';
import {
  adPlatforms,
  audienceInputSchema,
  createAudienceSchema,
  estimateInputSchema,
} from '@swift-wing/shared';
import { signalAudienceRemovals, signalAudienceSyncs } from '@swift-wing/workflows/client';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { describeConnections } from '../connections/describe-connections.ts';
import { HttpError } from '../http-error.ts';
import { requireFound, requireParameters } from '../leads/list-request.ts';
import { isAdmin, requireUser } from '../require-workspace.ts';
import type { AudienceOptions } from './audience-options.ts';
import { addAudience, noAudience, saveAudience, syncAudience } from './change-audiences.ts';
import { estimateAudience } from './estimate-audience.ts';

const audienceParameter = z.object({ audienceId: z.uuid() });
const syncsQuery = z.object({ before: z.uuid().optional() });

function createReaders({ access, requireWorkspace }: AudienceOptions) {
  const readView = async (request: FastifyRequest) => ({
    workspaceId: await requireWorkspace(request),
    platformsSetUp: access.platformsSetUp,
    at: access.now(),
  });
  const readOwner = async (request: FastifyRequest) => ({
    userId: requireUser(request),
    isAdmin: isAdmin(request),
    workspaceId: await requireWorkspace(request),
  });
  const readReference = async (request: FastifyRequest) => ({
    ...requireParameters(audienceParameter, request, noAudience),
    workspaceId: await requireWorkspace(request),
  });
  return { readOwner, readReference, readView };
}

function registerReadRoutes(server: FastifyInstance, options: AudienceOptions) {
  const { access, database } = options;
  const { readReference, readView } = createReaders(options);

  server.get('/audiences', async (request, reply) => {
    const audiences = await listAudiences(database, await readView(request));
    reply.header('cache-control', 'no-store');
    return { audiences };
  });

  server.get('/audiences/options', async (request, reply) => {
    const { workspaceId } = await readView(request);
    const { platformsSetUp } = access;
    const [lists, platforms, names, companyCountries] = await Promise.all([
      listAudienceLists(database, workspaceId),
      describeConnections(database, { workspaceId, platformsSetUp, names: adPlatforms }),
      listAudienceNames(database, workspaceId),
      readCompanyCountries(database, workspaceId),
    ]);
    reply.header('cache-control', 'no-store');
    return { lists, platforms, names, companyCountries };
  });

  server.post('/audiences/estimate', async (request) => {
    const { workspaceId } = await readView(request);
    const input = estimateInputSchema.parse(request.body);
    return estimateAudience(database, { ...input, workspaceId });
  });

  server.get('/audiences/:audienceId', async (request, reply) => {
    const { audienceId } = await readReference(request);
    const view = await readView(request);
    reply.header('cache-control', 'no-store');
    return requireFound(await findAudience(database, { ...view, audienceId }), noAudience);
  });

  server.get('/audiences/:audienceId/syncs', async (request, reply) => {
    const { audienceId } = await readReference(request);
    const view = await readView(request);
    const { before } = syncsQuery.parse(request.query);
    requireFound(await findAudienceState(database, { ...view, audienceId }), noAudience);
    reply.header('cache-control', 'no-store');
    return listAudienceSyncs(database, { workspaceId: view.workspaceId, audienceId, before });
  });
}

export function registerAudienceRoutes(server: FastifyInstance, options: AudienceOptions) {
  const { access, database, signalWithStart } = options;
  const { readOwner, readReference } = createReaders(options);
  registerReadRoutes(server, options);

  server.post('/audiences', async (request, reply) => {
    const owner = await readOwner(request);
    const { id, isNew } = await addAudience(
      options,
      owner,
      createAudienceSchema.parse(request.body),
    );
    reply.code(isNew ? 201 : 200);
    return { id };
  });

  server.post('/audiences/:audienceId/syncs', async (request, reply) => {
    await syncAudience(options, await readReference(request));
    return reply.code(202).send();
  });

  server.post('/audiences/:audienceId/pause', async (request, reply) => {
    const reference = await readReference(request);
    if (!(await pauseAudience(database, { ...reference, at: access.now() }))) {
      throw new HttpError(404, noAudience);
    }
    return reply.code(204).send();
  });

  server.post('/audiences/:audienceId/resume', async (request, reply) => {
    const reference = await readReference(request);
    const targetIds = requireFound(await resumeAudience(database, reference), noAudience);
    await signalAudienceSyncs(signalWithStart, targetIds);
    return reply.code(204).send();
  });

  server.post('/audiences/:audienceId/settings', async (request, reply) => {
    const { audienceId } = await readReference(request);
    const owner = await readOwner(request);
    const input = audienceInputSchema.parse(request.body);
    await saveAudience(options, owner, { ...input, audienceId });
    return reply.code(204).send();
  });

  server.post('/audiences/:audienceId/removals', async (request, reply) => {
    const reference = await readReference(request);
    const targetIds = await repeatRemovals(database, { ...reference, at: access.now() });
    await signalAudienceRemovals(signalWithStart, requireFound(targetIds, noAudience));
    return reply.code(202).send();
  });

  server.post('/audiences/:audienceId/delete', async (request, reply) => {
    const reference = await readReference(request);
    const targetIds = await deleteAudience(database, { ...reference, at: access.now() });
    await signalAudienceRemovals(signalWithStart, requireFound(targetIds, noAudience));
    return reply.code(204).send();
  });
}
