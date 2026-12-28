import { randomUUID } from 'node:crypto';
import type { PageAnswer } from '@swift-wing/connections';
import { readConnectionSettings } from '@swift-wing/connections';
import { createDatabase, migrateDatabase } from '@swift-wing/database';
import { createEmptyDatabase } from '@swift-wing/database-testing';
import { createdSchema, sitesSchema } from '@swift-wing/shared';
import { afterAll } from 'vitest';
import { buildServer } from '../src/build-server.ts';
import { startRefusingTemporal } from './refuse-temporal.ts';
import { clerk, createToken } from './session-tokens.ts';

type Method = 'DELETE' | 'GET' | 'PATCH' | 'POST';
type Role = 'admin' | 'member';

export const visitorBrowser =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';

export async function openSitesApi() {
  const connectionString = await createEmptyDatabase(process.env['TEST_DATABASE_SERVER_URL'] ?? '');
  await migrateDatabase(connectionString);
  const { database, close } = createDatabase(connectionString, () => undefined);
  const { temporal, stop } = await startRefusingTemporal();
  const world: { at: Date; page: PageAnswer; fetches: number; log: string[] } = {
    at: new Date('2026-12-28T10:00:00.000Z'),
    page: { kind: 'no_answer' },
    fetches: 0,
    log: [],
  };
  const server = buildServer({
    clerk,
    connections: readConnectionSettings({ APP_URL: 'https://app.example' }),
    database,
    fetchPage: () => {
      world.fetches += 1;
      return Promise.resolve(world.page);
    },
    findOrganizationName: (id) => Promise.resolve(`Workspace ${id}`),
    logger: { stream: { write: (line: string) => void world.log.push(line) } },
    monthlyAllowanceMicros: null,
    now: () => world.at,
    temporal,
  });
  afterAll(async () => {
    await server.close();
    await close();
    stop();
  });

  function openWorkspace() {
    const organizationId = `org_${randomUUID()}`;
    const send = (method: Method, url: string, body?: object, role: Role = 'admin') =>
      server.inject({
        method,
        url,
        headers: { authorization: `Bearer ${createToken({ organizationId, role })}` },
        ...(body === undefined ? {} : { payload: body }),
      });
    const list = async () => sitesSchema.parse((await send('GET', '/sites')).json());
    return { list, organizationId, send };
  }

  async function openSite(domain = 'shop.example', change?: object) {
    const workspace = openWorkspace();
    const { id } = createdSchema.parse((await workspace.send('POST', '/sites', { domain })).json());
    if (change !== undefined) {
      await workspace.send('PATCH', `/sites/${id}`, change);
    }
    const read = async () => {
      const [site] = (await workspace.list()).sites;
      if (site === undefined) {
        throw new Error('The website is missing');
      }
      return site;
    };
    return { ...workspace, id, publicKey: (await read()).publicKey, read };
  }

  function collect(payload: string | object, headers: Record<string, string> = {}) {
    return server.inject({
      method: 'POST',
      url: '/collect',
      headers: {
        'content-type': 'text/plain;charset=UTF-8',
        origin: 'https://www.shop.example',
        'user-agent': visitorBrowser,
        ...headers,
      },
      payload: typeof payload === 'string' ? payload : JSON.stringify(payload),
    });
  }

  return { collect, database, openSite, openWorkspace, server, world };
}
