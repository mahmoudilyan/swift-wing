import { clerkPlugin, getAuth } from '@clerk/fastify';
import type { ClerkFastifyOptions } from '@clerk/fastify';
import multipart from '@fastify/multipart';
import { createDirectory } from '@swift-wing/billing';
import type { BillingSettings, Directory, StripeServer } from '@swift-wing/billing';
import {
  createConnectionAccess,
  readConnectionSettings,
  readWebhookSettings,
} from '@swift-wing/connections';
import type { ConnectionSettings, WebhookSettings } from '@swift-wing/connections';
import { maximumFileSize } from '@swift-wing/shared';
import { createResumePaidRuns } from '@swift-wing/workflows/client';
import type { Log, TemporalSettings } from '@swift-wing/workflows/client';
import fastify from 'fastify';
import type { FastifyRequest, FastifyServerOptions } from 'fastify';
import { answerError } from './answer-error.ts';
import { registerAudienceRoutes } from './audiences/register-audience-routes.ts';
import { registerWorkflowOptionRoutes } from './automations/register-workflow-option-routes.ts';
import { registerWorkflowRoutes } from './automations/register-workflow-routes.ts';
import { registerWorkflowTestRoutes } from './automations/register-workflow-test-routes.ts';
import { connectBilling } from './billing/connect-billing.ts';
import { registerBillingRoutes } from './billing/register-billing-routes.ts';
import { registerStripeWebhook } from './billing/register-stripe-webhook.ts';
import { connectToTemporal } from './connect-to-temporal.ts';
import { registerColumnRoutes } from './columns/register-column-routes.ts';
import { registerCompanySearchRoutes } from './companies/register-company-search-routes.ts';
import { registerConnectionRoutes } from './connections/register-connection-routes.ts';
import { createUserNames } from './create-user-names.ts';
import type { FindUserName } from './create-user-names.ts';
import { registerDataSourceRoutes } from './data-source/register-data-source-routes.ts';
import { registerImportRoutes } from './imports/register-import-routes.ts';
import { registerIntegrationRoutes } from './integrations/register-integration-routes.ts';
import { registerLeadRoutes } from './leads/register-lead-routes.ts';
import { registerListRoutes } from './lists/register-list-routes.ts';
import { registerToolRoutes } from './lists/register-tool-routes.ts';
import { registerSearchRoutes } from './people/register-search-routes.ts';
import { registerHealthRoutes } from './register-health-routes.ts';
import { createRequireWorkspace } from './require-workspace.ts';
import type { WorkspaceOptions } from './require-workspace.ts';
import { registerRunRoutes } from './runs/register-run-routes.ts';
import { registerDeletionRoutes } from './settings/register-deletion-routes.ts';
import { registerSettingsRoutes } from './settings/register-settings-routes.ts';
import type { FetchPage } from './sites/check-installation.ts';
import { registerCollectRoutes } from './sites/register-collect-routes.ts';
import { registerCalendlyWebhook } from './signals/register-calendly-webhook.ts';
import { registerSignalRoutes } from './signals/register-signal-routes.ts';
import { registerSiteRoutes } from './sites/register-site-routes.ts';
import { registerWorkspaceRoutes } from './workspaces/register-workspace-routes.ts';

type BuildServerOptions = WorkspaceOptions & {
  billing?: BillingSettings | null;
  clerk: ClerkFastifyOptions & { secretKey: string };
  connections?: ConnectionSettings;
  directory?: Directory;
  fetchPage?: FetchPage;
  findUserName?: FindUserName;
  isEmailSetUp?: boolean;
  isWorkerRunning?: () => Promise<boolean>;
  logger?: NonNullable<FastifyServerOptions['logger']>;
  now?: () => Date;
  storeSeconds?: number | undefined;
  stripeServer?: StripeServer | undefined;
  temporal: TemporalSettings;
  webhooks?: WebhookSettings;
};

const requestSerializers = {
  req: ({ host, ip, method, url }: FastifyRequest) => ({
    method,
    url: url.split('?', 1).join(''),
    host,
    remoteAddress: ip,
  }),
};

function hideQueryValues(logger: NonNullable<FastifyServerOptions['logger']>) {
  return logger === false
    ? false
    : { ...(logger === true ? {} : logger), serializers: requestSerializers };
}

const longerThanTheWebServer = 15_000;

export function buildServer({
  billing: billingSettings = null,
  clerk,
  connections = readConnectionSettings({}),
  directory = createDirectory(clerk),
  fetchPage,
  findUserName = createUserNames(clerk),
  isEmailSetUp = false,
  isWorkerRunning,
  logger = false,
  now = () => new Date(),
  storeSeconds,
  stripeServer,
  temporal,
  webhooks = readWebhookSettings({}),
  ...workspaceOptions
}: BuildServerOptions) {
  const { database } = workspaceOptions;
  const requireWorkspace = createRequireWorkspace(workspaceOptions);
  const server = fastify({ logger: hideQueryValues(logger) });
  const log: Log = (level, message, details) => {
    server.log[level](details, message);
  };
  const { close, pingTemporal, ...backgroundWork } = connectToTemporal(temporal, {
    database,
    isWorkerRunning,
    log,
  });
  server.addHook('onClose', close);
  const billing =
    billingSettings === null
      ? null
      : connectBilling({
          database,
          log,
          now,
          onCreditsAdded: createResumePaidRuns({ database, now, ...backgroundWork }),
          settings: billingSettings,
          stripeServer,
        });
  const areaOptions = {
    access: createConnectionAccess({ database, settings: connections, log, now }),
    billing,
    database,
    directory,
    findUserName,
    isEmailSetUp,
    log,
    now,
    requireWorkspace,
    storeSeconds,
    webhooks,
    ...backgroundWork,
  };
  server.setErrorHandler(answerError);
  registerHealthRoutes(server, { database, log, pingTemporal });
  registerStripeWebhook(server, billing);
  registerCalendlyWebhook(server, areaOptions);
  registerCollectRoutes(server, areaOptions);
  const sessionOptions = {
    ...clerk,
    hookName: 'onRequest' as const,
    clockSkewInMs: longerThanTheWebServer,
  };
  server.register(async (authenticated) => {
    await authenticated.register(clerkPlugin, sessionOptions);
    await authenticated.register(multipart, {
      attachFieldsToBody: true,
      limits: { fields: 4, files: 1, fileSize: maximumFileSize },
    });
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
    registerLeadRoutes(authenticated, areaOptions);
    registerColumnRoutes(authenticated, areaOptions);
    registerRunRoutes(authenticated, areaOptions);
    registerListRoutes(authenticated, areaOptions);
    registerImportRoutes(authenticated, areaOptions);
    registerSearchRoutes(authenticated, areaOptions);
    registerToolRoutes(authenticated, areaOptions);
    registerCompanySearchRoutes(authenticated, areaOptions);
    registerConnectionRoutes(authenticated, areaOptions);
    registerAudienceRoutes(authenticated, areaOptions);
    registerWorkflowRoutes(authenticated, areaOptions);
    registerWorkflowTestRoutes(authenticated, areaOptions);
    registerWorkflowOptionRoutes(authenticated, areaOptions);
    registerIntegrationRoutes(authenticated, areaOptions);
    registerSignalRoutes(authenticated, areaOptions);
    registerSiteRoutes(authenticated, { ...areaOptions, appUrl: connections.appUrl, fetchPage });
  });
  return server;
}
