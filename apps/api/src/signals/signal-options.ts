import { createSigningSecret } from '@swift-wing/connections';
import { readSignalOptions } from '@swift-wing/database';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AutomationOptions } from '../automations/automation-options.ts';
import { describeContext } from '../automations/check-definition.ts';
import { requireParameters } from '../leads/list-request.ts';

export const noSignal = 'This signal does not exist.';

const signalParameter = z.object({ signalId: z.uuid() });
const hitParameter = z.object({ hitId: z.uuid() });

type RequestOptions = Pick<AutomationOptions, 'requireWorkspace'>;

export async function readSignalReference(
  { requireWorkspace }: RequestOptions,
  request: FastifyRequest,
) {
  const { signalId } = requireParameters(signalParameter, request, noSignal);
  return { workspaceId: await requireWorkspace(request), signalId };
}

export async function readHitReference(
  { requireWorkspace }: RequestOptions,
  request: FastifyRequest,
) {
  const { hitId } = requireParameters(hitParameter, request, noSignal);
  return { workspaceId: await requireWorkspace(request), hitId };
}

export function readChoices(options: AutomationOptions, workspaceId: string) {
  const { signingKey } = options.webhooks;
  return readSignalOptions(options.database, {
    ...describeContext(options, workspaceId),
    signingSecret: signingKey === undefined ? null : createSigningSecret(signingKey, workspaceId),
  });
}
