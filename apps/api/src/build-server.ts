import { clerkPlugin, getAuth } from '@clerk/fastify';
import type { ClerkFastifyOptions } from '@clerk/fastify';
import { createDirectory } from '@swift-wing/billing';
import type { BillingSettings, Directory, StripeServer } from '@swift-wing/billing';
import { resumeRunsWithCredits } from '@swift-wing/database';
import type { Log, TemporalSettings } from '@swift-wing/workflows/client';
import fastify from 'fastify';
import type { FastifyServerOptions } from 'fastify';
import { answerError } from './answer-error.ts';
import { connectBilling } from './billing/connect-billing.ts';
import { registerBillingRoutes } from './billing/register-billing-routes.ts';
import { registerStripeWebhook } from './billing/register-stripe-webhook.ts';
import { connectToTemporal } from './connect-to-temporal.ts';
import { registerDataSourceRoutes } from './data-source/register-data-source-routes.ts';
import { createRequireWorkspace } from './require-workspace.ts';
import type { WorkspaceOptions } from './require-workspace.ts';
import { registerDeletionRoutes } from './settings/register-deletion-routes.ts';
import { registerSettingsRoutes } from './settings/register-settings-routes.ts';
import { registerSheetRoutes } from './sheets/register-sheet-routes.ts';
import { registerWorkspaceRoutes } from './workspaces/register-workspace-routes.ts';

type BuildServerOptions = WorkspaceOptions & {
  billing?: BillingSettings | null;
  clerk: ClerkFastifyOptions & { secretKey: string };
  directory?: Directory;
  isEmailSetUp?: boolean;
  logger?: NonNullable<FastifyServerOptions['logger']>;
  now?: () => Date;
  stripeServer?: StripeServer | undefined;
  temporal: TemporalSettings;
};

export function buildServer({
  billing: billingSettings = null,
  clerk,
  directory = createDirectory(clerk),
  isEmailSetUp = false,
  logger = false,
  now = () => new Date(),
  stripeServer,
  temporal,
  ...workspaceOptions
}: BuildServerOptions) {
  const { database } = workspaceOptions;
  const requireWorkspace = createRequireWorkspace(workspaceOptions);
  const server = fastify({ logger });
  const log: Log = (level, message, details) => {
    server.log[level](details, message);
  };
  const { close, ...backgroundWork } = connectToTemporal(temporal, { database, log });
  server.addHook('onClose', close);
  const billing =
    billingSettings === null
      ? null
      : connectBilling({
          database,
          log,
          now,
          onCreditsAdded: async (workspaceId) => {
            await resumeRunsWithCredits(database, { at: now(), workspaceId });
          },
          settings: billingSettings,
          stripeServer,
        });
  const areaOptions = {
    billing,
    database,
    directory,
    isEmailSetUp,
    now,
    requireWorkspace,
    ...backgroundWork,
  };
  server.setErrorHandler(answerError);
  server.get('/health', () => ({ status: 'ok' }));
  registerStripeWebhook(server, billing);
  server.register(async (authenticated) => {
    await authenticated.register(clerkPlugin, { ...clerk, hookName: 'onRequest' });
    authenticated.addHook('onRequest', async (request, reply) => {
      if (!getAuth(request).isAuthenticated) {
        await reply.code(401).send({ error: 'Unauthenticated' });
      }
    });
    authenticated.get('/me', (request) => ({ userId: getAuth(request).userId }));
    registerBillingRoutes(authenticated, areaOptions);
    registerDataSourceRoutes(authenticated, areaOptions);
    registerDeletionRoutes(authenticated, areaOptions);
    registerSettingsRoutes(authenticated, areaOptions);
    registerWorkspaceRoutes(authenticated, areaOptions);
    await registerSheetRoutes(authenticated, areaOptions);
  });
  return server;
}
