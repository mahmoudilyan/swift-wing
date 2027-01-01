import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { createSignalDefinition, listStepActions } from '@swift-wing/shared';
import type {
  CreateTrackedSignal,
  SignalAction,
  SignalKind,
  SignalSettings,
  TrackedSignalInput,
  WorkflowProblem,
} from '@swift-wing/shared';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import {
  connections,
  sheets,
  sites,
  trackedSignals,
  workflows,
  workspaces,
} from '../schema/index.ts';
import { createWorkflow, renameWorkflow, saveDefinition, switchWorkflow } from './automations.ts';
import type { FindProblems } from './automations.ts';
import { lockWorkflow } from './automation-versions.ts';
import type { WorkflowReference } from './automation-versions.ts';
import { findHubspotReader } from './hubspot-account.ts';
import { isOneOf } from './id-lists.ts';
import { isLiveConnection } from './live-connection.ts';
import { lockRequest } from './lock-list.ts';
import { isOwnSignal } from './signal-names.ts';

const maximumSignals = 100;

export type SignalReference = { workspaceId: string; signalId: string };
type Owner = { workspaceId: string; userId: string; findProblems: FindProblems };
type Refusal =
  | 'site_missing'
  | 'calendly_missing'
  | 'hubspot_not_ready'
  | 'list_missing'
  | 'live_list'
  | 'left_out_list_missing'
  | 'workflow_missing';
type Refused = { status: Refusal } | { status: 'problems'; problems: WorkflowProblem[] };
export type CreatedSignal =
  { status: 'created'; id: string } | { status: 'other_workspace' | 'too_many' } | Refused;
export type ChangedSignal = { status: 'saved' } | { status: 'not_found' | 'other_kind' } | Refused;
export type SwitchedSignal =
  { status: 'switched'; enabled: boolean } | { status: 'not_found' } | Refused;

type Signal = typeof trackedSignals.$inferSelect;

class RefusedError extends Error {
  readonly refused: Refused;

  constructor(refused: Refused) {
    super('The signal is refused');
    this.refused = refused;
  }
}

async function answerRefusal<Result>(work: Promise<Result>): Promise<Refused | Result> {
  try {
    return await work;
  } catch (error) {
    if (error instanceof RefusedError) {
      return error.refused;
    }
    throw error;
  }
}

function refuse(status: Refusal): never {
  throw new RefusedError({ status });
}

function requireNoProblems(
  result: { status: string } | { status: 'problems'; problems: WorkflowProblem[] },
) {
  if ('problems' in result) {
    throw new RefusedError(result);
  }
  if (!['created', 'saved', 'switched'].includes(result.status)) {
    throw new Error(`The workflow of a signal is ${result.status}`);
  }
}

async function requireSite(transaction: Transaction, workspaceId: string, siteId: string | null) {
  if (siteId === null) {
    return;
  }
  const found = await transaction
    .select({ id: sites.id })
    .from(sites)
    .where(and(eq(sites.id, siteId), eq(sites.workspaceId, workspaceId), isNull(sites.deletedAt)))
    .for('share');
  if (found.length === 0) {
    refuse('site_missing');
  }
}

async function requireAccount(
  transaction: Transaction,
  { workspaceId, kind }: { workspaceId: string; kind: SignalKind },
) {
  if (kind !== 'meeting') {
    return;
  }
  const found = await transaction
    .select({ id: connections.id })
    .from(connections)
    .where(
      and(
        eq(connections.workspaceId, workspaceId),
        eq(connections.platform, 'calendly'),
        isLiveConnection,
      ),
    )
    .for('share');
  if (found.length === 0) {
    refuse('calendly_missing');
  }
}

async function requireCustomerCheck(
  transaction: Transaction,
  { workspaceId, isNew }: { workspaceId: string; isNew: boolean },
) {
  const { obstacle } = isNew
    ? await findHubspotReader(transaction, { workspaceId })
    : { obstacle: null };
  if (obstacle === 'not_connected' || obstacle === 'needs_sign_in') {
    refuse('hubspot_not_ready');
  }
}

async function requireList(
  transaction: Transaction,
  { workspaceId, sheetId, mayBeLive }: { workspaceId: string; sheetId: string; mayBeLive: boolean },
) {
  const [list] = await transaction
    .select({ isLive: sheets.isLive })
    .from(sheets)
    .where(
      and(eq(sheets.id, sheetId), eq(sheets.workspaceId, workspaceId), isNull(sheets.deletedAt)),
    )
    .for('share');
  if (list === undefined) {
    refuse('list_missing');
  }
  if (list.isLive && !mayBeLive) {
    refuse('live_list');
  }
}

async function chooseLeftOut(
  transaction: Transaction,
  { workspaceId, sheetIds }: { workspaceId: string; sheetIds: readonly string[] },
  before: readonly string[],
) {
  const found = await transaction
    .select({ id: sheets.id })
    .from(sheets)
    .where(
      and(
        isOneOf(sheets.id, sheetIds),
        eq(sheets.workspaceId, workspaceId),
        isNull(sheets.deletedAt),
      ),
    );
  const live = new Set(found.map(({ id }) => id));
  if (sheetIds.some((id) => !live.has(id) && !before.includes(id))) {
    refuse('left_out_list_missing');
  }
  return sheetIds.filter((id) => live.has(id));
}

async function requireChosenWorkflow(
  transaction: Transaction,
  {
    workspaceId,
    actions,
    ownId,
  }: { workspaceId: string; actions: readonly SignalAction[]; ownId: string | null },
) {
  const chosen = actions.find((action) => action.type === 'start_workflow')?.workflowId;
  if (chosen === undefined) {
    return;
  }
  const found = await transaction
    .select({ id: workflows.id })
    .from(workflows)
    .where(
      and(
        eq(workflows.id, chosen),
        eq(workflows.workspaceId, workspaceId),
        eq(workflows.startKind, 'signal_happens'),
        isNull(workflows.deletedAt),
      ),
    );
  if (found.length === 0 || chosen === ownId) {
    refuse('workflow_missing');
  }
}

function readSiteId(settings: SignalSettings) {
  return 'siteId' in settings ? settings.siteId : null;
}

function describeList({ settings, sheetId }: Pick<TrackedSignalInput, 'settings' | 'sheetId'>) {
  return { sheetId, mayBeLive: 'sheetId' in settings };
}

type OwnWorkflow = {
  signalId: string;
  name: string;
  actions: readonly SignalAction[];
  isOn: boolean;
};

async function createOwnWorkflow(
  transaction: Transaction,
  { workspaceId, userId, findProblems }: Owner,
  { signalId, name, actions, isOn }: OwnWorkflow,
): Promise<string> {
  const definition = createSignalDefinition({
    ...{ signalId, actions, previousSteps: [] },
    makeId: randomUUID,
  });
  const problems = findProblems(definition, isOn);
  if (problems.length > 0) {
    throw new RefusedError({ status: 'problems', problems });
  }
  const workflowId = randomUUID();
  requireNoProblems(
    await createWorkflow(transaction, {
      ...{ workspaceId, userId, name, definition },
      requestId: workflowId,
    }),
  );
  if (isOn) {
    await switchOwnWorkflow(transaction, { workspaceId, workflowId, findProblems }, true);
  }
  return workflowId;
}

async function switchOwnWorkflow(
  transaction: Transaction,
  reference: WorkflowReference & { findProblems: FindProblems },
  enabled: boolean,
) {
  requireNoProblems(await switchWorkflow(transaction, { ...reference, enabled }));
}

async function countSignals(transaction: Transaction, workspaceId: string) {
  await transaction
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .for('no key update');
  return transaction.$count(trackedSignals, isOwnSignal(workspaceId));
}

async function insertSignal(
  transaction: Transaction,
  owner: Owner,
  { requestId: id, name, settings, sheetId, actions, ...input }: CreateTrackedSignal,
) {
  const { workspaceId } = owner;
  const { monthlyLimitMicros, leaveOutCustomers, leaveOutSheetIds, mostPerDay, restDays } = input;
  await requireSite(transaction, workspaceId, readSiteId(settings));
  await requireAccount(transaction, { workspaceId, kind: settings.kind });
  await requireCustomerCheck(transaction, { workspaceId, isNew: leaveOutCustomers });
  await requireList(transaction, { workspaceId, ...describeList({ settings, sheetId }) });
  const leftOut = await chooseLeftOut(transaction, { workspaceId, sheetIds: leaveOutSheetIds }, []);
  await requireChosenWorkflow(transaction, { workspaceId, actions, ownId: null });
  const hasSteps = listStepActions(actions).length > 0;
  const own = { signalId: id, name, actions, isOn: true };
  await transaction.insert(trackedSignals).values({
    ...{ id, workspaceId, name, settings, sheetId, actions, mostPerDay, restDays },
    ...{ monthlyLimitMicros, kind: settings.kind, leaveOutCustomers },
    siteId: readSiteId(settings),
    leaveOutSheetIds: leftOut,
    workflowId: hasSteps ? await createOwnWorkflow(transaction, owner, own) : null,
    enabledSince: sql`clock_timestamp()`,
    createdBy: owner.userId,
  });
}

export function createTrackedSignal(
  database: Database,
  { signal, ...owner }: Owner & { signal: CreateTrackedSignal },
): Promise<CreatedSignal> {
  const { requestId } = signal;
  return answerRefusal(
    database.transaction(async (transaction): Promise<CreatedSignal> => {
      await lockRequest(transaction, requestId);
      const [existing] = await transaction
        .select({ workspaceId: trackedSignals.workspaceId })
        .from(trackedSignals)
        .where(eq(trackedSignals.id, requestId));
      if (existing !== undefined) {
        return existing.workspaceId === owner.workspaceId
          ? { status: 'created', id: requestId }
          : { status: 'other_workspace' };
      }
      if ((await countSignals(transaction, owner.workspaceId)) >= maximumSignals) {
        return { status: 'too_many' };
      }
      await insertSignal(transaction, owner, signal);
      return { status: 'created', id: requestId };
    }),
  );
}

async function lockOwnSignal(
  transaction: Transaction,
  { workspaceId, signalId }: SignalReference,
): Promise<Signal | undefined> {
  const [signal] = await transaction
    .select()
    .from(trackedSignals)
    .where(and(eq(trackedSignals.id, signalId), isOwnSignal(workspaceId)))
    .for('no key update');
  return signal;
}

async function saveOwnWorkflow(
  transaction: Transaction,
  owner: Owner,
  { before, change }: { before: Signal; change: TrackedSignalInput },
): Promise<string | null> {
  const { workspaceId, findProblems, userId } = owner;
  const { actions, name } = change;
  const { id: signalId, workflowId } = before;
  const hasSteps = listStepActions(actions).length > 0;
  const isOn = before.enabledSince !== null;
  if (workflowId === null) {
    const own = { signalId, name, actions, isOn };
    return hasSteps ? createOwnWorkflow(transaction, owner, own) : null;
  }
  const reference = { workspaceId, workflowId, findProblems };
  await renameWorkflow(transaction, { workspaceId, workflowId, name });
  if (!hasSteps) {
    await switchOwnWorkflow(transaction, reference, false);
    return workflowId;
  }
  const current = await lockWorkflow(transaction, reference);
  if (current === undefined) {
    throw new Error('A signal has a deleted workflow');
  }
  const definition = createSignalDefinition({
    ...{ signalId, actions, previousSteps: current.definition.steps },
    makeId: randomUUID,
  });
  requireNoProblems(
    await saveDefinition(transaction, current, { definition, findProblems, userId }),
  );
  if (isOn && listStepActions(before.actions).length === 0) {
    await switchOwnWorkflow(transaction, reference, true);
  }
  return workflowId;
}

async function saveChange(
  transaction: Transaction,
  owner: Owner,
  { before, change }: { before: Signal; change: TrackedSignalInput },
) {
  const { workspaceId } = owner;
  const { monthlyLimitMicros, mostPerDay, name, restDays, settings, sheetId } = change;
  const { leaveOutCustomers, leaveOutSheetIds: sheetIds } = change;
  await requireCustomerCheck(transaction, {
    workspaceId,
    isNew: leaveOutCustomers && !before.leaveOutCustomers,
  });
  await requireList(transaction, { workspaceId, ...describeList(change) });
  const leaveOutSheetIds = await chooseLeftOut(
    transaction,
    { workspaceId, sheetIds },
    before.leaveOutSheetIds,
  );
  const isDetached = before.detachedAt !== null;
  const actions = isDetached ? before.actions : change.actions;
  if (!isDetached) {
    const ownId = before.workflowId;
    await requireChosenWorkflow(transaction, { workspaceId, actions, ownId });
  }
  const isRestarted = before.enabledSince !== null && !isDeepStrictEqual(before.settings, settings);
  await transaction
    .update(trackedSignals)
    .set({
      ...{ actions, monthlyLimitMicros, leaveOutSheetIds, mostPerDay, name },
      ...{ leaveOutCustomers, restDays, settings, sheetId },
      siteId: readSiteId(settings),
      workflowId: isDetached
        ? before.workflowId
        : await saveOwnWorkflow(transaction, owner, { before, change }),
      updatedAt: sql`clock_timestamp()`,
      ...(isRestarted ? { enabledSince: sql`clock_timestamp()` } : {}),
    })
    .where(eq(trackedSignals.id, before.id));
}

export function changeTrackedSignal(
  database: Database,
  { signalId, signal: change, ...owner }: Owner & { signalId: string; signal: TrackedSignalInput },
): Promise<ChangedSignal> {
  const { workspaceId } = owner;
  return answerRefusal(
    database.transaction(async (transaction): Promise<ChangedSignal> => {
      await requireSite(transaction, workspaceId, readSiteId(change.settings));
      await requireAccount(transaction, { workspaceId, kind: change.settings.kind });
      const before = await lockOwnSignal(transaction, { workspaceId, signalId });
      if (before === undefined) {
        return { status: 'not_found' };
      }
      if (before.kind !== change.settings.kind) {
        return { status: 'other_kind' };
      }
      await saveChange(transaction, owner, { before, change });
      return { status: 'saved' };
    }),
  );
}

async function requirePlaces(transaction: Transaction, { workspaceId, signalId }: SignalReference) {
  const [signal] = await transaction
    .select({ kind: trackedSignals.kind, siteId: trackedSignals.siteId })
    .from(trackedSignals)
    .where(and(eq(trackedSignals.id, signalId), isOwnSignal(workspaceId)));
  if (signal !== undefined) {
    await requireSite(transaction, workspaceId, signal.siteId);
    await requireAccount(transaction, { workspaceId, kind: signal.kind });
  }
}

async function saveSwitch(
  transaction: Transaction,
  { actions, detachedAt, id, workflowId, workspaceId }: Signal,
  { enabled, findProblems }: { enabled: boolean; findProblems: FindProblems },
) {
  const hasSteps = detachedAt !== null || listStepActions(actions).length > 0;
  if (workflowId !== null && (hasSteps || !enabled)) {
    await switchOwnWorkflow(transaction, { workspaceId, workflowId, findProblems }, enabled);
  }
  await transaction
    .update(trackedSignals)
    .set({
      enabledSince: enabled ? sql`clock_timestamp()` : null,
      disabledAt: enabled ? null : sql`clock_timestamp()`,
      updatedAt: sql`clock_timestamp()`,
    })
    .where(eq(trackedSignals.id, id));
}

export function switchTrackedSignal(
  database: Database,
  {
    enabled,
    findProblems,
    ...reference
  }: SignalReference & { enabled: boolean; findProblems: FindProblems },
): Promise<SwitchedSignal> {
  const { workspaceId } = reference;
  return answerRefusal(
    database.transaction(async (transaction): Promise<SwitchedSignal> => {
      if (enabled) {
        await requirePlaces(transaction, reference);
      }
      const signal = await lockOwnSignal(transaction, reference);
      if (signal === undefined) {
        return { status: 'not_found' };
      }
      if ((signal.enabledSince !== null) === enabled) {
        return { status: 'switched', enabled };
      }
      if (enabled) {
        await requireList(transaction, { workspaceId, ...describeList(signal) });
      }
      await saveSwitch(transaction, signal, { enabled, findProblems });
      return { status: 'switched', enabled };
    }),
  );
}

export function deleteTrackedSignal(
  database: Database,
  reference: SignalReference,
): Promise<boolean> {
  return database.transaction(async (transaction) => {
    const signal = await lockOwnSignal(transaction, reference);
    if (signal === undefined) {
      return false;
    }
    const { workspaceId } = reference;
    const { workflowId } = signal;
    if (workflowId !== null) {
      const own = { workspaceId, workflowId, findProblems: () => [] };
      await switchOwnWorkflow(transaction, own, false);
    }
    await transaction
      .update(trackedSignals)
      .set({
        enabledSince: null,
        disabledAt: sql`clock_timestamp()`,
        deletedAt: sql`clock_timestamp()`,
        updatedAt: sql`clock_timestamp()`,
      })
      .where(eq(trackedSignals.id, signal.id));
    return true;
  });
}
