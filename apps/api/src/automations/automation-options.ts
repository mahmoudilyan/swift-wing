import type { ConnectionAccess, WebhookSettings } from '@swift-wing/connections';
import { findWorkflow } from '@swift-wing/database';
import type { Database } from '@swift-wing/database';
import { maximumWorkflowBytes } from '@swift-wing/shared';
import type { SignalWithStart } from '@swift-wing/workflows/client';
import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { answerError } from '../answer-error.ts';
import { HttpError } from '../http-error.ts';
import { requireFound, requireParameters } from '../leads/list-request.ts';
import type { RequireWorkspace } from '../require-workspace.ts';

export type AutomationOptions = {
  access: ConnectionAccess;
  database: Database;
  requireWorkspace: RequireWorkspace;
  signalWithStart: SignalWithStart;
  webhooks: WebhookSettings;
};

const workflowParameter = z.object({ workflowId: z.uuid() });
const stepParameter = z.object({ stepId: z.uuid() });

export const noWorkflow = 'This workflow does not exist.';

export const definitionRoute = {
  bodyLimit: maximumWorkflowBytes,
  errorHandler: (error: FastifyError, request: FastifyRequest, reply: FastifyReply) =>
    answerError(
      error.code === 'FST_ERR_CTP_BODY_TOO_LARGE'
        ? new HttpError(400, 'The request is not valid.')
        : error,
      request,
      reply,
    ),
};

export async function readWorkflowReference(
  { requireWorkspace }: Pick<AutomationOptions, 'requireWorkspace'>,
  request: FastifyRequest,
) {
  const { workflowId } = requireParameters(workflowParameter, request, noWorkflow);
  return { workspaceId: await requireWorkspace(request), workflowId };
}

export async function readStepReference(
  options: Pick<AutomationOptions, 'requireWorkspace'>,
  request: FastifyRequest,
) {
  const reference = await readWorkflowReference(options, request);
  return { ...reference, ...requireParameters(stepParameter, request, noWorkflow) };
}

export async function requireWorkflow(
  database: Database,
  reference: { workspaceId: string; workflowId: string },
) {
  return requireFound(await findWorkflow(database, reference), noWorkflow);
}
