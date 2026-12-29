import { fetchPage as fetchPublicPage, readUserAgent } from '@swift-wing/connections';
import {
  changeSite,
  createSite,
  deleteSite,
  findSettings,
  listSites,
  saveInstallCheck,
} from '@swift-wing/database';
import type { Database } from '@swift-wing/database';
import { changeSiteSchema, createSiteSchema, maximumSites } from '@swift-wing/shared';
import type { InstallCheck, Sites } from '@swift-wing/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { HttpError } from '../http-error.ts';
import { requireFound, requireParameters } from '../leads/list-request.ts';
import { isAdmin, requireAdmin, requireUser } from '../require-workspace.ts';
import type { RequireWorkspace } from '../require-workspace.ts';
import { checkInstallation } from './check-installation.ts';
import type { FetchPage } from './check-installation.ts';

export type SiteOptions = {
  appUrl: string | undefined;
  database: Database;
  fetchPage?: FetchPage | undefined;
  isEmailSetUp: boolean;
  now: () => Date;
  requireWorkspace: RequireWorkspace;
};

type SitePlace = { siteId: string; workspaceId: string };

const siteParameter = z.object({ siteId: z.uuid() });
const noSite = 'This website does not exist.';
const sameCheckMs = 5000;

export function registerSiteRoutes(
  server: FastifyInstance,
  {
    appUrl,
    database,
    fetchPage = fetchPublicPage,
    isEmailSetUp,
    now,
    requireWorkspace,
  }: SiteOptions,
) {
  async function readSite(request: FastifyRequest) {
    const { siteId } = requireParameters(siteParameter, request, noSite);
    return { siteId, workspaceId: await requireWorkspace(request) };
  }

  server.get('/sites', async (request, reply): Promise<Sites> => {
    const workspaceId = await requireWorkspace(request);
    const clerkUserId = requireUser(request);
    reply.header('cache-control', 'no-store');
    const [sites, settings] = await Promise.all([
      listSites(database, { workspaceId, at: now() }),
      findSettings(database, { workspaceId, clerkUserId }),
    ]);
    return {
      isAdmin: isAdmin(request),
      appUrl: appUrl ?? null,
      emailsFirstVisit: isEmailSetUp && settings?.emails.firstVisit === true,
      sites,
    };
  });

  server.post('/sites', async (request, reply) => {
    const workspaceId = await requireWorkspace(request);
    requireAdmin(request);
    const values = createSiteSchema.parse(request.body);
    const userId = requireUser(request);
    const created = await createSite(database, { workspaceId, userId, ...values });
    if (created.status === 'exists') {
      throw new HttpError(409, 'This website is already here.', { code: 'site_exists' });
    }
    if (created.status === 'too_many') {
      throw new HttpError(409, `A workspace can have ${maximumSites} websites.`);
    }
    reply.code(201);
    return { id: created.siteId };
  });

  server.patch('/sites/:siteId', async (request, reply) => {
    const site = await readSite(request);
    requireAdmin(request);
    const change = changeSiteSchema.parse(request.body);
    if (!(await changeSite(database, { ...site, ...change }))) {
      throw new HttpError(404, noSite);
    }
    return reply.code(204).send();
  });

  server.delete('/sites/:siteId', async (request, reply) => {
    const site = await readSite(request);
    requireAdmin(request);
    if (!(await deleteSite(database, { ...site, at: now() }))) {
      throw new HttpError(404, noSite);
    }
    return reply.code(204).send();
  });

  async function checkSite(place: SitePlace): Promise<InstallCheck> {
    const [found] = await listSites(database, { ...place, at: now() });
    const site = requireFound(found, noSite);
    const { check } = site;
    if (check !== null && now().getTime() - new Date(check.checkedAt).getTime() < sameCheckMs) {
      return check;
    }
    const options = { appUrl, fetchPage, now, userAgent: readUserAgent(appUrl) };
    const installCheck = await checkInstallation(site, options);
    await saveInstallCheck(database, { ...place, installCheck });
    return installCheck;
  }

  const running = new Map<string, Promise<InstallCheck>>();

  server.post('/sites/:siteId/check', async (request): Promise<InstallCheck> => {
    const place = await readSite(request);
    const key = `${place.workspaceId} ${place.siteId}`;
    const check = running.get(key) ?? checkSite(place);
    running.set(key, check);
    try {
      return await check;
    } finally {
      running.delete(key);
    }
  });
}
