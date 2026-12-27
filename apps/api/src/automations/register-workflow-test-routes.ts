import { createWorkflowTest, findWorkflowTest, stopOldWorkflowTests } from '@swift-wing/database';
import { startWorkflowTestSchema } from '@swift-wing/shared';
import type { WorkflowTest } from '@swift-wing/shared';
import { runAutomationTest, signalRun } from '@swift-wing/workflows/client';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { HttpError } from '../http-error.ts';
import { noLead, requireFound, requireParameters } from '../leads/list-request.ts';
import { requireUser } from '../require-workspace.ts';
import { definitionRoute } from './automation-options.ts';
import type { AutomationOptions } from './automation-options.ts';
import { requireSavable } from './check-definition.ts';

const testParameter = z.object({ testId: z.uuid() });
const noTest = 'This test does not exist.';

export function registerWorkflowTestRoutes(server: FastifyInstance, options: AutomationOptions) {
  const { access, database, requireWorkspace, signalWithStart } = options;

  async function endOldTests() {
    for (const run of await stopOldWorkflowTests(database, { at: access.now() })) {
      await signalRun(signalWithStart, run);
    }
  }

  server.post('/workflow-tests', definitionRoute, async (request, reply) => {
    const userId = requireUser(request);
    const workspaceId = await requireWorkspace(request);
    const input = startWorkflowTestSchema.parse(request.body);
    await requireSavable(options, workspaceId, input.definition);
    await endOldTests();
    const created = await createWorkflowTest(database, { ...input, userId, workspaceId });
    switch (created.status) {
      case 'not_found':
        throw new HttpError(404, noLead);
      case 'already_running':
        throw new HttpError(409, 'A test is already running.', { code: created.status });
      case 'created':
        await runAutomationTest(signalWithStart, created.testId);
        return reply.code(202).send({ id: created.testId });
    }
  });

  server.get('/workflow-tests/:testId', async (request, reply): Promise<WorkflowTest> => {
    const { testId } = requireParameters(testParameter, request, noTest);
    const workspaceId = await requireWorkspace(request);
    const test = await findWorkflowTest(database, { workspaceId, testId, at: access.now() });
    reply.header('cache-control', 'no-store');
    return requireFound(test, noTest);
  });
}
