import {
  createWorkflow,
  deleteWorkflow,
  listSelectedLeads,
  renameWorkflow,
  saveWorkflow,
  sendStepAgain,
  startByHand,
  switchWorkflow,
} from '@swift-wing/database';
import { maximumHandStarts } from '@swift-wing/shared';
import type {
  changeWorkflowSchema,
  createWorkflowSchema,
  saveWorkflowSchema,
  startWorkflowSchema,
} from '@swift-wing/shared';
import { nudgeAutomations, signalEnrollments, signalRun } from '@swift-wing/workflows/client';
import type { z } from 'zod';
import { HttpError } from '../http-error.ts';
import { requireFound } from '../leads/list-request.ts';
import { noWorkflow } from './automation-options.ts';
import type { AutomationOptions } from './automation-options.ts';
import { createProblemFinder, refuseProblems, requireSavable } from './check-definition.ts';

type Reference = { workspaceId: string; workflowId: string };
type Owner = { workspaceId: string; userId: string };

const enrollmentsToldAtOnce = 200;

const conflicts = {
  changed: 'Someone else saved this workflow first.',
  off: 'This workflow is off.',
  not_by_hand: "This workflow doesn't start by hand.",
  other_list: 'This workflow starts with leads of another list.',
  other_workspace: 'This workflow cannot be created. Try again.',
  step_removed: 'This step is no longer in the workflow.',
} as const;

function refuse(status: keyof typeof conflicts | 'not_found'): never {
  throw status === 'not_found'
    ? new HttpError(404, noWorkflow)
    : new HttpError(409, conflicts[status], { code: status });
}

export async function addWorkflow(
  options: AutomationOptions,
  owner: Owner,
  input: z.output<typeof createWorkflowSchema>,
) {
  await requireSavable(options, owner.workspaceId, input.definition);
  const created = await createWorkflow(options.database, { ...owner, ...input });
  return created.status === 'created' ? { id: created.id, version: 1 } : refuse(created.status);
}

export async function saveDefinition(
  options: AutomationOptions,
  owner: Owner & Reference,
  input: z.output<typeof saveWorkflowSchema>,
) {
  const findProblems = await createProblemFinder(options, owner.workspaceId);
  const saved = await saveWorkflow(options.database, { ...owner, ...input, findProblems });
  switch (saved.status) {
    case 'saved':
      return { version: saved.version, onTheirWay: saved.onTheirWay };
    case 'problems':
      return refuseProblems(saved.problems);
    default:
      return refuse(saved.status);
  }
}

export async function changeSettings(
  options: AutomationOptions,
  reference: Reference,
  change: z.output<typeof changeWorkflowSchema>,
) {
  const { database, signalWithStart } = options;
  if ('name' in change) {
    return requireFound(await renameWorkflow(database, { ...reference, ...change }), noWorkflow);
  }
  const findProblems = await createProblemFinder(options, reference.workspaceId);
  const switched = await switchWorkflow(database, {
    ...reference,
    ...change,
    findProblems: (definition) => findProblems(definition, true),
  });
  if (switched.status === 'problems') {
    return refuseProblems(switched.problems);
  }
  if (switched.status === 'not_found') {
    return refuse(switched.status);
  }
  await nudgeAutomations(signalWithStart);
  const { enabled, name, onTheirWay } = switched;
  return { enabled, name, onTheirWay };
}

export async function removeWorkflow(
  { database, signalWithStart }: AutomationOptions,
  reference: Reference,
) {
  const { enrollmentIds, runIds } = requireFound(
    await deleteWorkflow(database, reference),
    noWorkflow,
  );
  for (const runId of runIds) {
    await signalRun(signalWithStart, { workspaceId: reference.workspaceId, runId });
  }
  await signalEnrollments(signalWithStart, enrollmentIds.slice(0, enrollmentsToldAtOnce));
}

export async function sendAgain(
  { database, signalWithStart }: AutomationOptions,
  step: Reference & { stepId: string; version: number; at: Date },
) {
  const result = await sendStepAgain(database, step);
  if (result.status !== 'sent') {
    return refuse(result.status);
  }
  await nudgeAutomations(signalWithStart);
  return { sent: result.sent, skipped: result.skipped };
}

export async function startWithLeads(
  { database, signalWithStart }: AutomationOptions,
  { selection, ...request }: Reference & z.output<typeof startWorkflowSchema>,
) {
  const rowIds = await listSelectedLeads(database, {
    workspaceId: request.workspaceId,
    sheetId: request.sheetId,
    selection,
    limit: maximumHandStarts + 1,
  });
  if (rowIds.length > maximumHandStarts) {
    throw new HttpError(400, 'Select up to 5,000 leads at once.');
  }
  const result = await startByHand(database, { ...request, rowIds });
  if (result.status !== 'started') {
    return refuse(result.status);
  }
  await nudgeAutomations(signalWithStart);
  return { started: result.started, skipped: result.skipped };
}
