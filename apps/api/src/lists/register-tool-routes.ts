import { openToolSearch, readToolSearch } from '@swift-wing/database';
import { toolTextSchema } from '@swift-wing/shared';
import type { ToolChoices } from '@swift-wing/shared';
import { runToolSearch } from '@swift-wing/workflows/client';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { HttpError } from '../http-error.ts';
import { requireToolSource } from './data-sources.ts';
import { requireList } from './refusals.ts';
import type { ListRouteOptions } from './register-list-routes.ts';
import { waitWhileCounting } from './wait-while-counting.ts';

const querySchema = z.object({ text: toolTextSchema });

export function registerToolRoutes(
  server: FastifyInstance,
  {
    database,
    requireWorkspace,
    signalWithStart,
    longestWaitMs = 8000,
  }: ListRouteOptions & { longestWaitMs?: number },
) {
  server.get('/tools', async (request): Promise<ToolChoices> => {
    const { text } = querySchema.parse(request.query);
    await requireWorkspace(request);
    await requireToolSource(database);
    const search = await openToolSearch(database, text);
    const choices = requireList(await readToolSearch(database, text));
    if (choices.status === 'done') {
      return choices;
    }
    if (!(await runToolSearch(signalWithStart, search))) {
      throw new HttpError(503, 'We could not look up the tools. Try again.');
    }
    return requireList(
      await waitWhileCounting(() => readToolSearch(database, text), longestWaitMs),
    );
  });
}
