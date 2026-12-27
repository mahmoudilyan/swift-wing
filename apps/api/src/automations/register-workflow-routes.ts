import { findStepFailures, findWorkflowStatistics, listWorkflows } from '@swift-wing/database';
import {
  changeWorkflowSchema,
  createWorkflowSchema,
  failurePageSize,
  saveWorkflowSchema,
  sendAgainSchema,
  startWorkflowSchema,
  workflowListQuerySchema,
  workflowPageSize,
} from '@swift-wing/shared';
import type { WorkflowDetail, WorkflowFailures, WorkflowList } from '@swift-wing/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireFound } from '../leads/list-request.ts';
import { requireUser } from '../require-workspace.ts';
import {
  definitionRoute,
  noWorkflow,
  readStepReference,
  readWorkflowReference,
  requireWorkflow,
} from './automation-options.ts';
import type { AutomationOptions } from './automation-options.ts';
import {
  addWorkflow,
  changeSettings,
  removeWorkflow,
  saveDefinition,
  sendAgain,
  startWithLeads,
} from './change-workflow.ts';
import { createProblemFinder } from './check-definition.ts';

const startBodyLimit = 256 * 1024;
const pageSchema = z.object({ page: z.coerce.number().int().min(1).max(100_000).catch(1) });

function registerReadRoutes(server: FastifyInstance, options: AutomationOptions) {
  const { access, database, requireWorkspace } = options;

  server.get('/workflows', async (request, reply): Promise<WorkflowList> => {
    const workspaceId = await requireWorkspace(request);
    const { page, search, state } = workflowListQuerySchema.parse(request.query);
    reply.header('cache-control', 'no-store');
    return listWorkflows(database, {
      workspaceId,
      search,
      states: state,
      limit: workflowPageSize,
      offset: (page - 1) * workflowPageSize,
      at: access.now(),
    });
  });

  server.get('/workflows/:workflowId', async (request, reply): Promise<WorkflowDetail> => {
    const reference = await readWorkflowReference(options, request);
    const workflow = await requireWorkflow(database, reference);
    const [findProblems, { state, statistics }] = await Promise.all([
      createProblemFinder(options, reference.workspaceId),
      findWorkflowStatistics(database, workflow, { at: access.now() }),
    ]);
    const { definition, enabled, id, name, version } = workflow;
    reply.header('cache-control', 'no-store');
    return {
      id,
      name,
      enabled,
      version,
      definition,
      state,
      problems: findProblems(definition, true),
      statistics,
    };
  });

  server.get(
    '/workflows/:workflowId/steps/:stepId/failures',
    async (request, reply): Promise<WorkflowFailures> => {
      const step = await readStepReference(options, request);
      const { page } = pageSchema.parse(request.query);
      const failures = await findStepFailures(database, {
        ...step,
        at: access.now(),
        limit: failurePageSize,
        offset: (page - 1) * failurePageSize,
      });
      reply.header('cache-control', 'no-store');
      return requireFound(failures, noWorkflow);
    },
  );
}

export function registerWorkflowRoutes(server: FastifyInstance, options: AutomationOptions) {
  const { access, requireWorkspace } = options;
  registerReadRoutes(server, options);

  server.post('/workflows', definitionRoute, async (request, reply) => {
    const owner = { userId: requireUser(request), workspaceId: await requireWorkspace(request) };
    const created = await addWorkflow(options, owner, createWorkflowSchema.parse(request.body));
    return reply.code(201).send(created);
  });

  server.put('/workflows/:workflowId', definitionRoute, async (request) => {
    const reference = await readWorkflowReference(options, request);
    const owner = { ...reference, userId: requireUser(request) };
    return saveDefinition(options, owner, saveWorkflowSchema.parse(request.body));
  });

  server.patch('/workflows/:workflowId', async (request) => {
    const reference = await readWorkflowReference(options, request);
    return changeSettings(options, reference, changeWorkflowSchema.parse(request.body));
  });

  server.delete('/workflows/:workflowId', async (request, reply) => {
    await removeWorkflow(options, await readWorkflowReference(options, request));
    return reply.code(204).send();
  });

  server.post('/workflows/:workflowId/steps/:stepId/send-again', async (request, reply) => {
    const step = await readStepReference(options, request);
    const { version } = sendAgainSchema.parse(request.body);
    const result = await sendAgain(options, { ...step, version, at: access.now() });
    return reply.code(202).send(result);
  });

  server.post(
    '/workflows/:workflowId/starts',
    { bodyLimit: startBodyLimit },
    async (request, reply) => {
      const reference = await readWorkflowReference(options, request);
      const started = await startWithLeads(options, {
        ...reference,
        ...startWorkflowSchema.parse(request.body),
      });
      return reply.code(202).send(started);
    },
  );
}
