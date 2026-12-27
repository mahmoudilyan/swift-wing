import { randomUUID } from 'node:crypto';
import type { Directory } from '@swift-wing/billing';
import { createConnectionAccess, readConnectionSettings } from '@swift-wing/connections';
import type { PlatformName } from '@swift-wing/connections';
import { approveSignIn, connectAccount, startFakePlatforms } from '@swift-wing/connections/testing';
import {
  createDatabase,
  ensureWorkspace,
  importLeads,
  migrateDatabase,
} from '@swift-wing/database';
import { createEmptyDatabase } from '@swift-wing/database-testing';
import type { LeadField } from '@swift-wing/shared';
import { afterAll, beforeEach, vi } from 'vitest';
import { buildServer } from '../src/build-server.ts';
import { offlineTemporal } from './offline-temporal.ts';
import { clerk, createToken } from './session-tokens.ts';

type Method = 'GET' | 'POST';
type Options = { platforms?: readonly PlatformName[] };

const variables: Record<PlatformName, string> = {
  linkedin: 'LINKEDIN_CLIENT',
  meta: 'META_APP',
  google_ads: 'GOOGLE_ADS_CLIENT',
  hubspot: 'HUBSPOT_CLIENT',
  slack: 'SLACK_CLIENT',
};
const everyPlatform = ['linkedin', 'meta', 'google_ads', 'hubspot', 'slack'] as const;
const fields = [
  'name',
  'company',
  'work_email',
  'phone',
  'country',
] as const satisfies readonly LeadField[];
export type ApiLead = Partial<Record<(typeof fields)[number], string>>;

export async function openAdsApi({ platforms = everyPlatform }: Options = {}) {
  const connectionString = await createEmptyDatabase(process.env['TEST_DATABASE_SERVER_URL'] ?? '');
  await migrateDatabase(connectionString);
  const { database, close } = createDatabase(connectionString, console.error);
  const clock = { aheadMs: 0 };
  const now = () => new Date(Date.now() + clock.aheadMs);
  const fake = await startFakePlatforms({ now });
  const settings = readConnectionSettings({
    APP_URL: 'http://localhost:5173',
    CONNECTION_KEY: Buffer.alloc(32, 7).toString('base64'),
    ...Object.fromEntries(
      Object.entries(fake.environment).filter(
        ([name]) =>
          !/_(ID|SECRET)$/.test(name) ||
          platforms.some((platform) => name.startsWith(variables[platform])),
      ),
    ),
  });
  const logLines: string[] = [];
  const directory: Directory = {
    deleteOrganization: () => Promise.resolve(),
    findEmail: () => Promise.resolve(null),
    listMembers: () => Promise.resolve([]),
    renameOrganization: () => Promise.resolve(),
  };
  const findUserName = vi.fn(() => Promise.resolve('Ada Lovelace'));
  const server = buildServer({
    clerk,
    connections: settings,
    database,
    directory,
    findOrganizationName: () => Promise.resolve('Kestrel Robotics'),
    findUserName,
    logger: { stream: { write: (line) => logLines.push(line) } },
    monthlyAllowanceMicros: null,
    now,
    temporal: offlineTemporal,
  });
  const access = createConnectionAccess({ database, settings, log: () => undefined, now });

  beforeEach(() => {
    clock.aheadMs = 0;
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

  async function openWorkspace(clerkOrganizationId = `org_${randomUUID()}`) {
    const workspaceId = await ensureWorkspace(database, {
      clerkOrganizationId,
      monthlyAllowanceMicros: null,
    });

    function openPerson(userId: string) {
      const token = createToken({ organizationId: clerkOrganizationId, userId });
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
          const cells = fields.map((field) => lead[field] ?? '');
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
      send: openPerson(`user_${randomUUID()}`),
      connect: (platform: PlatformName) =>
        connectAccount({ database, access, workspaceId, platform }),
    };
  }

  return {
    access,
    approveSignIn,
    clock,
    database,
    fake,
    findUserName,
    logLines,
    openWorkspace,
    query,
  };
}

export type AdsWorkspace = Awaited<
  ReturnType<Awaited<ReturnType<typeof openAdsApi>>['openWorkspace']>
>;
