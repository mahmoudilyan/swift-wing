import {
  changeTrackedSignal,
  createTrackedSignal,
  deleteTrackedSignal,
  markHitWrong,
  previewSignal,
  readWorkflowContext,
  switchTrackedSignal,
} from '@swift-wing/database';
import { findWorkflowProblems, offeredSignalKinds } from '@swift-wing/shared';
import type {
  CreateTrackedSignal,
  PreviewSignal,
  SignalPreview,
  TrackedSignalInput,
  WorkflowDefinition,
} from '@swift-wing/shared';
import { nudgeAutomations, signalEnrollments, signalRun } from '@swift-wing/workflows/client';
import type { AutomationOptions } from '../automations/automation-options.ts';
import { describeContext, refuseProblems } from '../automations/check-definition.ts';
import { HttpError } from '../http-error.ts';
import { noSignal } from './signal-options.ts';

type Owner = { workspaceId: string; userId: string };
type Reference = { workspaceId: string; signalId: string };

const refusals = {
  not_offered: [422, 'This kind of signal cannot be tracked yet. Choose another.'],
  site_missing: [422, 'This website was deleted. Choose another.'],
  list_missing: [422, 'This list was deleted. Choose another.'],
  live_list: [422, 'A list that updates by itself takes no new leads. Choose another.'],
  left_out_list_missing: [422, 'A list you leave out was deleted. Choose again.'],
  workflow_missing: [422, 'This workflow was deleted or starts another way. Choose another.'],
  calendly_missing: [422, 'Calendly is not connected. Connect it first.'],
  hubspot_not_ready: [422, 'Sign in to HubSpot first to leave out customers.'],
  other_kind: [409, 'A signal keeps its kind. Make a new one.'],
  other_workspace: [409, 'This signal cannot be created. Try again.'],
  too_many: [409, 'This workspace tracks 100 signals, which is the most. Delete one first.'],
} as const;

type Refusal =
  | { status: keyof typeof refusals | 'not_found' }
  | { status: 'problems'; problems: Parameters<typeof refuseProblems>[0] };

function refuse(refused: Refusal): never {
  if ('problems' in refused) {
    refuseProblems(refused.problems);
  }
  if (refused.status === 'not_found') {
    throw new HttpError(404, noSignal);
  }
  const [status, message] = refusals[refused.status];
  throw new HttpError(status, message, { code: refused.status });
}

function refuseUnoffered({ settings }: Pick<TrackedSignalInput, 'settings'>) {
  if (!offeredSignalKinds.includes(settings.kind)) {
    refuse({ status: 'not_offered' });
  }
}

async function createStepChecker(options: AutomationOptions, { signalId, workspaceId }: Reference) {
  const context = await readWorkflowContext(
    options.database,
    describeContext(options, workspaceId),
  );
  const signals = [...(context.signals ?? []), { id: signalId, name: '' }];
  return (definition: WorkflowDefinition, isInUse: boolean) =>
    findWorkflowProblems(definition, { ...context, signals }).filter(
      ({ blocks }) => isInUse || blocks === 'save',
    );
}

export async function addSignal(
  options: AutomationOptions,
  owner: Owner,
  signal: CreateTrackedSignal,
) {
  refuseUnoffered(signal);
  const reference = { workspaceId: owner.workspaceId, signalId: signal.requestId };
  const findProblems = await createStepChecker(options, reference);
  const created = await createTrackedSignal(options.database, { ...owner, findProblems, signal });
  return created.status === 'created' ? { id: created.id } : refuse(created);
}

export async function changeSignal(
  options: AutomationOptions,
  reference: Owner & Reference,
  signal: TrackedSignalInput,
) {
  refuseUnoffered(signal);
  const findProblems = await createStepChecker(options, reference);
  const changed = await changeTrackedSignal(options.database, {
    ...{ ...reference, findProblems, signal },
  });
  if (changed.status !== 'saved') {
    refuse(changed);
  }
}

export async function switchSignal(
  options: AutomationOptions,
  reference: Reference,
  enabled: boolean,
) {
  const findProblems = await createStepChecker(options, reference);
  const switched = await switchTrackedSignal(options.database, {
    ...{ ...reference, enabled, findProblems },
  });
  if (switched.status !== 'switched') {
    refuse(switched);
  }
}

export async function removeSignal({ database }: AutomationOptions, reference: Reference) {
  if (!(await deleteTrackedSignal(database, reference))) {
    refuse({ status: 'not_found' });
  }
}

export async function markWrong(
  { access, database, signalWithStart }: AutomationOptions,
  { hitId, userId, workspaceId }: Owner & { hitId: string },
) {
  const marked = await markHitWrong(database, { hitId, userId, workspaceId, at: access.now() });
  if (marked === undefined) {
    refuse({ status: 'not_found' });
  }
  for (const runId of marked.runIds) {
    await signalRun(signalWithStart, { workspaceId, runId });
  }
  await signalEnrollments(signalWithStart, marked.enrollmentIds);
  await nudgeAutomations(signalWithStart);
}

export async function readPreview(
  { access, database }: AutomationOptions,
  workspaceId: string,
  signal: PreviewSignal,
): Promise<SignalPreview> {
  refuseUnoffered(signal);
  const previewed = await previewSignal(database, { workspaceId, at: access.now(), signal });
  return previewed.status === 'previewed' ? previewed.preview : refuse(previewed);
}
