import { randomUUID } from 'node:crypto';
import multipart from '@fastify/multipart';
import { clerkPlugin } from '@clerk/fastify';
import { createConnectionAccess, readConnectionSettings } from '@swift-wing/connections';
import type { PlatformName } from '@swift-wing/connections';
import { approveSignIn, connectAccount, startFakePlatforms } from '@swift-wing/connections/testing';
import {
  createDatabase,
  ensureWorkspace,
  importLeads,
  migrateDatabase,
  saveCompanyCountries,
} from '@swift-wing/database';
import { createEmptyDatabase } from '@swift-wing/database-testing';
import { calendlySignatureHeader, platforms as everyPlatform } from '@swift-wing/shared';
import type { LeadField } from '@swift-wing/shared';
import type { Log, SignalWithStart } from '@swift-wing/workflows/client';
import fastify from 'fastify';
import { afterAll, beforeEach, vi } from 'vitest';
import { answerError } from '../src/answer-error.ts';
import { registerAudienceRoutes } from '../src/audiences/register-audience-routes.ts';
import { registerConnectionRoutes } from '../src/connections/register-connection-routes.ts';
import { registerImportRoutes } from '../src/imports/register-import-routes.ts';
import { registerCalendlyWebhook } from '../src/signals/register-calendly-webhook.ts';
import { createRequireWorkspace } from '../src/require-workspace.ts';
import { registerWorkspaceRoutes } from '../src/workspaces/register-workspace-routes.ts';
import { clerk, createToken } from './session-tokens.ts';
import type { Role } from './session-tokens.ts';

type Method = 'GET' | 'POST';
type Options = { platforms?: readonly PlatformName[] };

const variables: Record<PlatformName, string> = {
  linkedin: 'LINKEDIN_CLIENT',
  meta: 'META_APP',
  google_ads: 'GOOGLE_ADS_CLIENT',
  hubspot: 'HUBSPOT_CLIENT',
  slack: 'SLACK_CLIENT',
  calendly: 'CALENDLY_CLIENT',
};
const fields = [
  'name',
  'company',
  'work_email',
  'phone',
  'country',
  'agreed_to_ads_on',
  'ads_agreement',
] as const satisfies readonly LeadField[];
export type ApiLead = Partial<Record<(typeof fields)[number], string>>;
const usualLead: ApiLead = { country: 'United States' };

export async function openAdsApi({ platforms = everyPlatform }: Options = {}) {
  const connectionString = await createEmptyDatabase(process.env['TEST_DATABASE_SERVER_URL'] ?? '');
  await migrateDatabase(connectionString);
  const { database, close } = createDatabase(connectionString, console.error);
  const clock = { aheadMs: 0 };
  const now = () => new Date(Date.now() + clock.aheadMs);
  const fake = await startFakePlatforms({ now });
  const environment = {
    APP_URL: 'http://localhost:5173',
    CONNECTION_KEY: Buffer.alloc(32, 7).toString('base64'),
    ...Object.fromEntries(
      Object.entries(fake.environment).filter(
        ([name]) =>
          !/_(ID|SECRET)$/.test(name) ||
          platforms.some((platform) => name.startsWith(variables[platform])),
      ),
    ),
  };
  const settings = readConnectionSettings(environment);
  const logLines: string[] = [];
  const findUserName = vi.fn(() => Promise.resolve('Ada Lovelace'));
  const isEnrichmentAvailable = vi.fn(() => Promise.resolve(false));
  const signals: string[] = [];
  const temporal = { isAway: false };
  const signalWithStart: SignalWithStart = (_workflow, { workflowId }) => {
    signals.push(workflowId);
    return Promise.resolve(!temporal.isAway);
  };
  const server = fastify({ logger: { stream: { write: (line) => logLines.push(line) } } });
  const log: Log = (level, message, details) => {
    server.log[level](details, message);
  };
  const access = createConnectionAccess({ database, settings, log, now });
  const options = {
    access,
    billing: null,
    database,
    findUserName,
    isEnrichmentAvailable,
    log,
    now,
    requireWorkspace: createRequireWorkspace({
      database,
      findOrganizationName: () => Promise.resolve('Kestrel Robotics'),
      monthlyAllowanceMicros: null,
    }),
    signalWithStart,
  };
  server.setErrorHandler(answerError);
  registerCalendlyWebhook(server, options);
  await server.register(multipart, { attachFieldsToBody: true });
  await server.register(clerkPlugin, { ...clerk, hookName: 'onRequest' });
  registerAudienceRoutes(server, options);
  registerImportRoutes(server, options);
  registerConnectionRoutes(server, options);
  registerWorkspaceRoutes(server, options);

  beforeEach(() => {
    clock.aheadMs = 0;
    signals.length = 0;
    temporal.isAway = false;
    fake.clearInterruptions();
    fake.requests.length = 0;
  });
  afterAll(async () => {
    await server.close();
    await fake.stop();
    await close();
  });

  async function query<Row extends object>(text: string, values: readonly unknown[] = []) {
    const { rows } = await database.$client.query<Row>(text, [...values]);
    return rows;
  }

  function saveCountries(workspaceId: string, countries: readonly string[]) {
    const person = { userId: 'user_ada', userName: 'Ada Lovelace' };
    return database.transaction((transaction) =>
      saveCompanyCountries(transaction, { workspaceId, countries, person, at: now() }),
    );
  }

  async function openWorkspace(
    clerkOrganizationId = `org_${randomUUID()}`,
    { companyCountries = ['US'] }: { companyCountries?: readonly string[] } = {},
  ) {
    const workspaceId = await ensureWorkspace(database, {
      clerkOrganizationId,
      monthlyAllowanceMicros: null,
    });
    if (companyCountries.length > 0) {
      await saveCountries(workspaceId, companyCountries);
    }

    function openPerson(userId: string, role?: Role) {
      const token = createToken({ organizationId: clerkOrganizationId, role, userId });
      return async (method: Method, url: string, payload?: object) => {
        const response = await server.inject({
          method,
          url,
          headers: { authorization: `Bearer ${token}` },
          ...(payload === undefined ? {} : { payload }),
        });
        const body: unknown = response.body === '' ? undefined : response.json();
        return { status: response.statusCode, headers: response.headers, body };
      };
    }

    async function createList(leads: readonly ApiLead[], name = 'Freight buyers') {
      const result = await importLeads(database, {
        workspaceId,
        requestId: randomUUID(),
        destination: { name },
        fileName: 'buyers.csv',
        fileColumns: fields,
        targets: fields.map((field) => ({ kind: 'field', field })),
        rows: leads.map((lead, index) => {
          const cells = fields.map((field) => ({ ...usualLead, ...lead })[field] ?? '');
          return { lineNumber: index + 2, cells, original: cells, summary: '' };
        }),
        rejections: [],
      });
      if (result.status !== 'imported') {
        throw new Error(result.status);
      }
      return result.listId;
    }

    return {
      workspaceId,
      clerkOrganizationId,
      createList,
      openPerson,
      saveCountries: (countries: readonly string[]) => saveCountries(workspaceId, countries),
      send: openPerson(`user_${randomUUID()}`),
      sendAsMember: openPerson(`user_${randomUUID()}`, 'member'),
      connect: (platform: PlatformName) =>
        connectAccount({ database, access, workspaceId, platform }),
    };
  }

  async function deliver(
    subscriptionId: string,
    { body, signature }: { body: string; signature?: string },
  ) {
    const { statusCode } = await server.inject({
      method: 'POST',
      url: `/webhooks/calendly/${subscriptionId}`,
      headers: {
        'content-type': 'application/json',
        ...(signature === undefined ? {} : { [calendlySignatureHeader]: signature }),
      },
      payload: body,
    });
    return statusCode;
  }

  return {
    access,
    approveSignIn,
    clock,
    database,
    deliver,
    environment,
    fake,
    findUserName,
    isEnrichmentAvailable,
    logLines,
    openWorkspace,
    query,
    signals,
    temporal,
  };
}

export type AdsWorkspace = Awaited<
  ReturnType<Awaited<ReturnType<typeof openAdsApi>>['openWorkspace']>
>;
