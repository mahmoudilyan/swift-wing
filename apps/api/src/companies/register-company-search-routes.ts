import { readCompanyPreview, saveCompanySearch } from '@swift-wing/database';
import { companySearchRequestSchema } from '@swift-wing/shared';
import type { CompanyPreview } from '@swift-wing/shared';
import { runCompanySearch } from '@swift-wing/workflows/client';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { HttpError } from '../http-error.ts';
import { requireCompanySource } from '../lists/data-sources.ts';
import { requireList } from '../lists/refusals.ts';
import type { ListRouteOptions } from '../lists/register-list-routes.ts';
import { waitWhileCounting } from '../lists/wait-while-counting.ts';

const parametersSchema = z.object({ companySearchId: z.uuid().toLowerCase() });

export function registerCompanySearchRoutes(
  server: FastifyInstance,
  {
    database,
    requireWorkspace,
    signalWithStart,
    longestWaitMs = 8000,
  }: ListRouteOptions & { longestWaitMs?: number },
) {
  async function waitForCompanies(search: {
    workspaceId: string;
    searchId: string;
  }): Promise<CompanyPreview> {
    return requireList(
      await waitWhileCounting(() => readCompanyPreview(database, search), longestWaitMs),
    );
  }

  server.post('/companies/search', async (request) => {
    const { query } = companySearchRequestSchema.parse(request.body);
    const workspaceId = await requireWorkspace(request);
    await requireCompanySource(database);
    const saved = await saveCompanySearch(database, { workspaceId, query });
    if (saved.status === 'too_many') {
      throw new HttpError(
        429,
        'This workspace tried many different searches today. You can search again tomorrow.',
        { code: 'too_many_searches' },
      );
    }
    const search = { workspaceId, searchId: saved.searchId };
    const preview = await readCompanyPreview(database, search);
    if (preview?.status === 'done') {
      return preview;
    }
    if (!(await runCompanySearch(signalWithStart, saved))) {
      throw new HttpError(503, 'We could not count the companies. Try again.');
    }
    return waitForCompanies(search);
  });

  server.get('/companies/search/:companySearchId', async (request) => {
    const { companySearchId: searchId } = requireList(
      parametersSchema.safeParse(request.params).data,
    );
    const workspaceId = await requireWorkspace(request);
    return waitForCompanies({ workspaceId, searchId });
  });
}
