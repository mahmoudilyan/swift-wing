import { createSigningSecret, isSignedOut, PlatformError } from '@swift-wing/connections';
import {
  findDestination,
  listHandWorkflows,
  listLeadOptions,
  readWorkflowOptions,
} from '@swift-wing/database';
import {
  channelOptionsQuerySchema,
  handWorkflowsQuerySchema,
  leadOptionsQuerySchema,
  platformLabels,
} from '@swift-wing/shared';
import type { FastifyInstance } from 'fastify';
import { gaveNoAnswer, requirePlatform } from '../connections/connection-refusals.ts';
import { HttpError } from '../http-error.ts';
import type { AutomationOptions } from './automation-options.ts';
import { describeContext } from './check-definition.ts';
import { createAccountCache } from './create-account-cache.ts';

type Destination = 'hubspot' | 'slack';
type Option = { id: string; name: string };
type Property = { name: string; label: string };

const mostChannels = 100;

function isNotConnected(platform: Destination) {
  return new HttpError(409, `${platformLabels[platform]} isn't connected.`, {
    code: 'not_connected',
  });
}

function createDestinationReader({ access, database }: AutomationOptions) {
  const { platformsSetUp } = access;
  return async <Value>(
    { platform, workspaceId }: { platform: Destination; workspaceId: string },
    read: (connectionId: string) => Promise<Value>,
  ): Promise<Value> => {
    requirePlatform(access, platform);
    const request = { workspaceId, platform, platformsSetUp };
    const { connectionId, state } = await findDestination(database, request);
    if (connectionId === null || state !== 'connected') {
      throw isNotConnected(platform);
    }
    try {
      return await read(connectionId);
    } catch (error) {
      if (isSignedOut(error)) {
        throw isNotConnected(platform);
      }
      throw error instanceof PlatformError ? gaveNoAnswer(platform) : error;
    }
  };
}

export function registerWorkflowOptionRoutes(server: FastifyInstance, options: AutomationOptions) {
  const { access, database, requireWorkspace, webhooks } = options;
  const readFrom = createDestinationReader(options);
  const keepChannels = createAccountCache<readonly Option[]>(access.now);
  const keepProperties = createAccountCache<readonly Property[]>(access.now);

  server.get('/workflow-options', async (request, reply) => {
    const workspaceId = await requireWorkspace(request);
    const { signingKey } = webhooks;
    reply.header('cache-control', 'no-store');
    return readWorkflowOptions(database, {
      ...describeContext(options, workspaceId),
      signingSecret: signingKey === undefined ? null : createSigningSecret(signingKey, workspaceId),
    });
  });

  server.get('/workflow-options/leads', async (request, reply) => {
    const workspaceId = await requireWorkspace(request);
    const query = leadOptionsQuerySchema.parse(request.query);
    reply.header('cache-control', 'no-store');
    return listLeadOptions(database, { workspaceId, ...query });
  });

  server.get('/workflow-options/by-hand', async (request, reply) => {
    const workspaceId = await requireWorkspace(request);
    const { sheetId } = handWorkflowsQuerySchema.parse(request.query);
    reply.header('cache-control', 'no-store');
    return listHandWorkflows(database, { workspaceId, sheetId });
  });

  server.get('/workflow-options/slack-channels', async (request, reply) => {
    const workspaceId = await requireWorkspace(request);
    const { search } = channelOptionsQuerySchema.parse(request.query);
    const channels = await readFrom({ platform: 'slack', workspaceId }, (connectionId) =>
      keepChannels(connectionId, () =>
        access.withAccessToken(connectionId, async ({ accessToken }) =>
          (await requirePlatform(access, 'slack').listChannels({ accessToken })).map(
            ({ id, name }) => ({ id, name }),
          ),
        ),
      ),
    );
    const wanted = search.replace(/^#/, '').toLowerCase();
    reply.header('cache-control', 'no-store');
    return channels
      .filter(({ name }) => name.toLowerCase().includes(wanted))
      .slice(0, mostChannels);
  });

  server.get('/workflow-options/hubspot-properties', async (request, reply) => {
    const workspaceId = await requireWorkspace(request);
    reply.header('cache-control', 'no-store');
    return readFrom({ platform: 'hubspot', workspaceId }, (connectionId) =>
      keepProperties(connectionId, () =>
        access.withAccessToken(connectionId, ({ accessToken }) =>
          requirePlatform(access, 'hubspot').listContactProperties({ accessToken }),
        ),
      ),
    );
  });
}
