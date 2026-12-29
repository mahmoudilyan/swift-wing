import { startClosing } from '@swift-wing/database';
import {
  chooseAccountSchema,
  completeSignInSchema,
  platformSchema,
  startSignInSchema,
} from '@swift-wing/shared';
import { signalConnectionCloses } from '@swift-wing/workflows/client';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { HttpError } from '../http-error.ts';
import { requireParameters } from '../leads/list-request.ts';
import { isAdmin, requireAdmin, requireUser } from '../require-workspace.ts';
import { cancelSignIn, chooseAccount, listSignInAccounts, noSignIn } from './choose-account.ts';
import { completePlatformSignIn } from './complete-platform-sign-in.ts';
import type { ConnectionOptions } from './connection-options.ts';
import { describeConnections } from './describe-connections.ts';
import { startPlatformSignIn } from './start-platform-sign-in.ts';

const platformParameter = z.object({ platform: platformSchema });
const signInParameter = z.object({ signInId: z.uuid() });
const connectionParameter = z.object({ connectionId: z.uuid() });
const noConnection = 'This account does not exist.';

export function registerConnectionRoutes(server: FastifyInstance, options: ConnectionOptions) {
  const { access, database, requireWorkspace, signalWithStart } = options;

  async function readOwner(request: FastifyRequest) {
    return { userId: requireUser(request), workspaceId: await requireWorkspace(request) };
  }

  async function readSignIn(request: FastifyRequest) {
    const { signInId } = requireParameters(signInParameter, request, noSignIn);
    return { ...(await readOwner(request)), signInId };
  }

  server.get('/connections', async (request, reply) => {
    const workspaceId = await requireWorkspace(request);
    const { platformsSetUp } = access;
    reply.header('cache-control', 'no-store');
    return { platforms: await describeConnections(database, { workspaceId, platformsSetUp }) };
  });

  server.post('/connections/:platform/sign-ins', async (request, reply) => {
    const owner = await readOwner(request);
    const { platform } = platformParameter.parse(request.params);
    const { returnTo } = startSignInSchema.parse(request.body);
    reply.code(201).header('cache-control', 'no-store');
    return startPlatformSignIn(options, { ...owner, platform, returnTo });
  });

  server.post('/connections/sign-ins/complete', async (request, reply) => {
    const owner = await readOwner(request);
    const callback = completeSignInSchema.parse(request.body);
    reply.header('cache-control', 'no-store');
    return completePlatformSignIn(options, owner, {
      ...callback,
      mayReplace: isAdmin(request),
    });
  });

  server.get('/connections/sign-ins/:signInId/accounts', async (request, reply) => {
    reply.header('cache-control', 'no-store');
    return listSignInAccounts(options, await readSignIn(request));
  });

  server.post('/connections/sign-ins/:signInId/account', async (request, reply) => {
    const signIn = await readSignIn(request);
    const { accountId } = chooseAccountSchema.parse(request.body);
    const chosen = await chooseAccount(options, {
      ...signIn,
      accountId,
      mayReplace: isAdmin(request),
    });
    reply.code(201);
    return chosen;
  });

  server.post('/connections/sign-ins/:signInId/cancel', async (request, reply) => {
    await cancelSignIn(options, await readSignIn(request));
    return reply.code(204).send();
  });

  server.post('/connections/:connectionId/disconnect', async (request, reply) => {
    const { connectionId } = requireParameters(connectionParameter, request, noConnection);
    const workspaceId = await requireWorkspace(request);
    requireAdmin(request);
    const state = await startClosing(database, { workspaceId, connectionId, at: access.now() });
    if (state === 'not_found') {
      throw new HttpError(404, noConnection);
    }
    if (state === 'closing') {
      await signalConnectionCloses(signalWithStart, [connectionId]);
    }
    return reply.code(204).send();
  });
}
