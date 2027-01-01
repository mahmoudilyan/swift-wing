import {
  mayAskAboutTools,
  previewLeads,
  readPeopleSearch,
  savePeopleSearch,
} from '@swift-wing/database';
import { leadPreviewRequestSchema, peopleSearchRequestSchema } from '@swift-wing/shared';
import type { PeoplePlan } from '@swift-wing/enrichment';
import type { LeadPreview, SearchPreview } from '@swift-wing/shared';
import { runPeopleSearch } from '@swift-wing/workflows/client';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { HttpError } from '../http-error.ts';
import { requirePeopleSource } from '../lists/data-sources.ts';
import { requireList } from '../lists/refusals.ts';
import type { ListRouteOptions } from '../lists/register-list-routes.ts';
import { waitWhileCounting } from '../lists/wait-while-counting.ts';

type SearchRequest = {
  workspaceId: string;
  searchId: string;
  leaveOutKnown: boolean;
  leaveOutDoNotContact: boolean;
};

const parametersSchema = z.object({ searchId: z.uuid().toLowerCase() });
const leaveOutSchema = z.object({
  leaveOutKnown: z.stringbool().default(true),
  leaveOutDoNotContact: z.stringbool().default(true),
});

export function registerSearchRoutes(
  server: FastifyInstance,
  {
    database,
    requireWorkspace,
    signalWithStart,
    longestWaitMs = 8000,
  }: ListRouteOptions & { longestWaitMs?: number },
) {
  async function waitForPeople(request: SearchRequest): Promise<SearchPreview> {
    return requireList(
      await waitWhileCounting(() => readPeopleSearch(database, request), longestWaitMs),
    );
  }

  async function requireToolQuestions(workspaceId: string, plan: PeoplePlan) {
    if (plan.kind !== 'through_companies') {
      return;
    }
    const { question } = plan;
    if (!(await mayAskAboutTools(database, { question, workspaceId }))) {
      throw new HttpError(
        429,
        'This workspace asked about many different tools today. Try again tomorrow.',
        { code: 'too_many_tools' },
      );
    }
  }

  server.post('/people-searches', async (request) => {
    const { rules, ...leaveOut } = peopleSearchRequestSchema.parse(request.body);
    const workspaceId = await requireWorkspace(request);
    await requireToolQuestions(workspaceId, await requirePeopleSource(database, rules));
    const saved = await savePeopleSearch(database, { workspaceId, rules });
    if (saved.status === 'too_many') {
      throw new HttpError(429, 'That was a lot of changes at once. Wait a moment.', {
        code: 'too_many_searches',
      });
    }
    const search = { workspaceId, searchId: saved.searchId, ...leaveOut };
    const preview = await readPeopleSearch(database, search);
    if (preview?.status === 'done') {
      return preview;
    }
    if (!(await runPeopleSearch(signalWithStart, saved.searchId))) {
      throw new HttpError(503, 'We could not count the people. Try again.');
    }
    return waitForPeople(search);
  });

  server.get('/people-searches/:searchId', async (request) => {
    const parameters = parametersSchema.safeParse(request.params);
    const { searchId } = requireList(parameters.data);
    const leaveOut = leaveOutSchema.parse(request.query);
    const workspaceId = await requireWorkspace(request);
    return waitForPeople({ workspaceId, searchId, ...leaveOut });
  });

  server.post('/leads/preview', async (request): Promise<LeadPreview> => {
    const { rules } = leadPreviewRequestSchema.parse(request.body);
    return previewLeads(database, { workspaceId: await requireWorkspace(request), rules });
  });
}
