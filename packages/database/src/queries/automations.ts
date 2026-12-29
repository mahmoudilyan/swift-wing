import { isDeepStrictEqual } from 'node:util';
import { asksHubspot, findNextTime, listSteps } from '@swift-wing/shared';
import type { WorkflowDefinition, WorkflowProblem, WorkflowStep } from '@swift-wing/shared';
import { and, asc, eq, inArray, isNull, notExists, notInArray, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import {
  runs,
  workflowEnrollments,
  workflowLookups,
  workflowRuns,
  workflowStepResults,
  workflows,
  workflowUses,
  workflowVersions,
} from '../schema/index.ts';
import type { workflowResource } from '../schema/index.ts';
import { lockWorkflow, readVersion } from './automation-versions.ts';
import type { LockedWorkflow, WorkflowReference } from './automation-versions.ts';
import { lockRequest } from './lock-list.ts';
import { changeRunStatus, finishedStatuses } from './run-status.ts';
import { detachSignal, lockOwningSignal, removeSignalWorkflow } from './signal-owners.ts';

type Resource = (typeof workflowResource.enumValues)[number];
type Use = { resource: Resource; resourceId: string };
export type FindProblems = (definition: WorkflowDefinition, isOn: boolean) => WorkflowProblem[];

export type NewWorkflow = {
  workspaceId: string;
  userId: string;
  requestId: string;
  name: string;
  definition: WorkflowDefinition;
};
export type SaveWorkflow = WorkflowReference & {
  userId: string;
  baseVersion: number;
  definition: WorkflowDefinition;
  findProblems: FindProblems;
};
type Refused = { status: 'not_found' } | { status: 'problems'; problems: WorkflowProblem[] };
export type SaveWorkflowResult =
  { status: 'saved'; version: number; onTheirWay: number } | { status: 'changed' } | Refused;
export type SwitchWorkflowResult =
  { status: 'switched'; name: string; enabled: boolean; onTheirWay: number } | Refused;

const onTheirWay = ['queued', 'active'] as const;

function listStepUses(step: WorkflowStep): Use[] {
  switch (step.type) {
    case 'add_to_audience':
      return step.audienceId === null
        ? []
        : [{ resource: 'audience', resourceId: step.audienceId }];
    case 'change_list':
      return step.sheetId === null ? [] : [{ resource: 'list', resourceId: step.sheetId }];
    case 'send_to_hubspot':
      return [{ resource: 'hubspot', resourceId: '' }];
    case 'if_else':
      return asksHubspot(step) ? [{ resource: 'hubspot', resourceId: '' }] : [];
    case 'post_to_slack':
      return [{ resource: 'slack', resourceId: '' }];
    default:
      return [];
  }
}

function listUses(definition: WorkflowDefinition) {
  const start = definition.start?.sheetId ?? null;
  const uses = [
    ...(start === null ? [] : [{ resource: 'list' as const, resourceId: start }]),
    ...listSteps(definition).flatMap(({ step }) => listStepUses(step)),
  ];
  return uses.filter(
    ({ resource, resourceId }, index) =>
      uses.findIndex((use) => use.resource === resource && use.resourceId === resourceId) === index,
  );
}

function readStart({ start }: WorkflowDefinition) {
  if (start === null) {
    throw new Error('A workflow without a start cannot be saved');
  }
  return {
    startKind: start.type,
    startSheetId: start.sheetId,
    startOutput: 'output' in start ? start.output : null,
    startSignalId: start.type === 'signal_happens' ? start.signalId : null,
  };
}

function findNextStart({ start, timeZone }: WorkflowDefinition, after: Date) {
  return start?.type === 'schedule' ? (findNextTime(start, timeZone, after) ?? null) : null;
}

async function readClock(transaction: Transaction) {
  const { rows } = await transaction.execute<{ at: string }>(
    sql`select to_json(clock_timestamp()) as at`,
  );
  return new Date(rows[0]?.at ?? Date.now());
}

async function insertVersion(
  transaction: Transaction,
  version: {
    workflowId: string;
    number: number;
    definition: WorkflowDefinition;
    createdBy: string;
  },
) {
  const [saved] = await transaction
    .insert(workflowVersions)
    .values(version)
    .returning({ id: workflowVersions.id });
  if (saved === undefined) {
    throw new Error('The workflow was not saved');
  }
  const uses = listUses(version.definition);
  if (uses.length > 0) {
    await transaction
      .insert(workflowUses)
      .values(uses.map((use) => ({ ...use, versionId: saved.id })));
  }
}

export function createWorkflow(
  database: Database | Transaction,
  { workspaceId, userId, requestId, name, definition }: NewWorkflow,
): Promise<{ status: 'created'; id: string } | { status: 'other_workspace' }> {
  return database.transaction(async (transaction) => {
    await lockRequest(transaction, requestId);
    const [existing] = await transaction
      .select({ workspaceId: workflows.workspaceId })
      .from(workflows)
      .where(eq(workflows.id, requestId));
    if (existing !== undefined && existing.workspaceId !== workspaceId) {
      return { status: 'other_workspace' };
    }
    if (existing === undefined) {
      await transaction
        .insert(workflows)
        .values({ id: requestId, workspaceId, name, createdBy: userId, ...readStart(definition) });
      await insertVersion(transaction, {
        workflowId: requestId,
        number: 1,
        definition,
        createdBy: userId,
      });
    }
    return { status: 'created', id: requestId };
  });
}

export function countOnTheirWay(database: Pick<Database, '$count'>, workflowId: string) {
  return database.$count(
    workflowEnrollments,
    and(
      eq(workflowEnrollments.workflowId, workflowId),
      inArray(workflowEnrollments.status, [...onTheirWay]),
    ),
  );
}

async function cancelRemovedSteps(
  transaction: Transaction,
  workflowId: string,
  definition: WorkflowDefinition,
) {
  const stepIds = listSteps(definition).map(({ step }) => step.id);
  await transaction
    .update(workflowEnrollments)
    .set({ status: 'cancelled' })
    .where(
      and(
        eq(workflowEnrollments.workflowId, workflowId),
        eq(workflowEnrollments.status, 'stopped'),
        sql`${workflowEnrollments.currentStepId} <> all(${sql.param(stepIds)}::uuid[])`,
      ),
    );
}

function isSameStart(left: WorkflowDefinition, right: WorkflowDefinition) {
  const describe = ({ start }: WorkflowDefinition) => ({
    type: start?.type,
    sheetId: start?.sheetId,
    output: start && 'output' in start ? start.output : undefined,
    verifiedOnly: start && 'verifiedOnly' in start ? start.verifiedOnly : undefined,
    signalId: start?.type === 'signal_happens' ? start.signalId : undefined,
  });
  return isDeepStrictEqual(describe(left), describe(right));
}

function isSameSchedule(left: WorkflowDefinition, right: WorkflowDefinition) {
  const describe = ({ start, timeZone }: WorkflowDefinition) =>
    start?.type === 'schedule' ? { every: start.every, time: start.time, timeZone } : undefined;
  return isDeepStrictEqual(describe(left), describe(right));
}

async function saveStart(
  transaction: Transaction,
  current: LockedWorkflow,
  saved: WorkflowDefinition,
) {
  const isOn = current.enabledSince !== null;
  const at = await readClock(transaction);
  const isRestarted = isOn && !isSameStart(current.definition, saved);
  const isStillDue = !isRestarted && isSameSchedule(current.definition, saved);
  const nextStartAt = isStillDue ? current.nextStartAt : findNextStart(saved, at);
  await transaction
    .update(workflows)
    .set({
      ...readStart(saved),
      currentVersion: current.currentVersion + 1,
      nextStartAt: isOn ? nextStartAt : null,
      updatedAt: at,
      ...(isRestarted ? { enabledSince: sql`clock_timestamp()`, lastStartAt: null } : {}),
    })
    .where(eq(workflows.id, current.id));
}

export async function saveDefinition(
  transaction: Transaction,
  current: LockedWorkflow,
  {
    definition,
    findProblems,
    userId,
  }: Pick<SaveWorkflow, 'definition' | 'findProblems' | 'userId'>,
): Promise<Extract<SaveWorkflowResult, { status: 'problems' | 'saved' }> & { isNew: boolean }> {
  const problems = findProblems(definition, current.enabledSince !== null);
  if (problems.length > 0) {
    return { status: 'problems', problems, isNew: false };
  }
  const isNew = !isDeepStrictEqual(current.definition, definition);
  const version = current.currentVersion + (isNew ? 1 : 0);
  if (isNew) {
    await insertVersion(transaction, {
      ...{ workflowId: current.id, number: version, definition, createdBy: userId },
    });
    await saveStart(transaction, current, definition);
    await cancelRemovedSteps(transaction, current.id, definition);
  }
  const onTheirWayCount = await countOnTheirWay(transaction, current.id);
  return { status: 'saved', version, onTheirWay: onTheirWayCount, isNew };
}

export function saveWorkflow(
  database: Database,
  { baseVersion, definition, findProblems, userId, ...reference }: SaveWorkflow,
): Promise<SaveWorkflowResult> {
  return database.transaction(async (transaction): Promise<SaveWorkflowResult> => {
    const signal = await lockOwningSignal(transaction, reference);
    const current = await lockWorkflow(transaction, reference);
    if (current === undefined) {
      return { status: 'not_found' };
    }
    if (current.currentVersion !== baseVersion) {
      return { status: 'changed' };
    }
    const change = { definition, findProblems, userId };
    const { isNew, ...saved } = await saveDefinition(transaction, current, change);
    if (isNew) {
      await detachSignal(transaction, signal);
    }
    return saved;
  });
}

export async function renameWorkflow(
  database: Database | Transaction,
  { workspaceId, workflowId, name }: WorkflowReference & { name: string },
) {
  const [renamed] = await database
    .update(workflows)
    .set({ name, updatedAt: sql`clock_timestamp()` })
    .where(
      and(
        eq(workflows.id, workflowId),
        eq(workflows.workspaceId, workspaceId),
        isNull(workflows.deletedAt),
      ),
    )
    .returning({ name: workflows.name, enabledSince: workflows.enabledSince });
  return renamed === undefined
    ? undefined
    : {
        name: renamed.name,
        enabled: renamed.enabledSince !== null,
        onTheirWay: await countOnTheirWay(database, workflowId),
      };
}

export function switchWorkflow(
  database: Database | Transaction,
  {
    enabled,
    findProblems,
    ...reference
  }: WorkflowReference & { enabled: boolean; findProblems: FindProblems },
): Promise<SwitchWorkflowResult> {
  return database.transaction(async (transaction): Promise<SwitchWorkflowResult> => {
    const current = await lockWorkflow(transaction, reference);
    if (current === undefined) {
      return { status: 'not_found' };
    }
    if (enabled !== (current.enabledSince !== null)) {
      const problems = enabled ? findProblems(current.definition, true) : [];
      if (problems.length > 0) {
        return { status: 'problems', problems };
      }
      const at = await readClock(transaction);
      await transaction
        .update(workflows)
        .set({
          enabledSince: enabled ? sql`clock_timestamp()` : null,
          nextStartAt: enabled ? findNextStart(current.definition, at) : null,
          updatedAt: at,
        })
        .where(eq(workflows.id, current.id));
    }
    return {
      status: 'switched',
      name: current.name,
      enabled,
      onTheirWay: await countOnTheirWay(transaction, current.id),
    };
  });
}

export async function endOwnRuns(
  transaction: Transaction,
  { workspaceId, workflowId }: WorkflowReference,
) {
  const waiting = transaction
    .select({ id: workflowLookups.stepResultId })
    .from(workflowLookups)
    .innerJoin(workflowStepResults, eq(workflowStepResults.id, workflowLookups.stepResultId))
    .innerJoin(workflowEnrollments, eq(workflowEnrollments.id, workflowStepResults.enrollmentId))
    .where(
      and(
        eq(workflowLookups.runId, runs.id),
        eq(workflowStepResults.status, 'open'),
        eq(workflowEnrollments.status, 'active'),
      ),
    );
  const unused = await transaction
    .select({ runId: runs.id, status: runs.status, revision: runs.revision })
    .from(runs)
    .innerJoin(workflowRuns, eq(workflowRuns.runId, runs.id))
    .where(
      and(
        eq(workflowRuns.workflowId, workflowId),
        eq(runs.kind, 'full'),
        notInArray(runs.status, [...finishedStatuses, 'ending']),
        notExists(waiting),
      ),
    )
    .orderBy(asc(runs.id))
    .for('update', { of: runs });
  const endedRunIds: string[] = [];
  for (const { runId, status: from, revision } of unused) {
    const change = { workspaceId, runId, revision, from, to: 'ending' as const };
    if (await changeRunStatus(transaction, change)) {
      endedRunIds.push(runId);
    }
  }
  return endedRunIds;
}

export function deleteWorkflow(
  database: Database,
  reference: WorkflowReference,
): Promise<{ enrollmentIds: string[]; runIds: string[] } | undefined> {
  return database.transaction(async (transaction) => {
    const signal = await lockOwningSignal(transaction, reference);
    const current = await lockWorkflow(transaction, reference);
    if (current === undefined) {
      return undefined;
    }
    await removeSignalWorkflow(transaction, signal);
    await transaction
      .update(workflows)
      .set({
        enabledSince: null,
        nextStartAt: null,
        deletedAt: sql`clock_timestamp()`,
        updatedAt: sql`clock_timestamp()`,
      })
      .where(eq(workflows.id, current.id));
    const active = await transaction
      .select({ id: workflowEnrollments.id, status: workflowEnrollments.status })
      .from(workflowEnrollments)
      .where(
        and(
          eq(workflowEnrollments.workflowId, current.id),
          inArray(workflowEnrollments.status, [...onTheirWay]),
        ),
      )
      .orderBy(asc(workflowEnrollments.id))
      .for('no key update');
    await transaction
      .update(workflowEnrollments)
      .set({ status: 'cancelled', finishedAt: sql`clock_timestamp()` })
      .where(
        and(
          eq(workflowEnrollments.workflowId, current.id),
          inArray(workflowEnrollments.status, [...onTheirWay]),
        ),
      );
    return {
      enrollmentIds: active.flatMap(({ id, status }) => (status === 'active' ? [id] : [])),
      runIds: await endOwnRuns(transaction, reference),
    };
  });
}

export async function findWorkflow(
  database: Pick<Database, 'select'>,
  { workspaceId, workflowId }: WorkflowReference,
) {
  const [workflow] = await database
    .select({
      id: workflows.id,
      name: workflows.name,
      number: workflows.currentVersion,
      enabledSince: workflows.enabledSince,
    })
    .from(workflows)
    .where(
      and(
        eq(workflows.id, workflowId),
        eq(workflows.workspaceId, workspaceId),
        isNull(workflows.deletedAt),
      ),
    );
  if (workflow === undefined) {
    return undefined;
  }
  const { number, enabledSince, ...found } = workflow;
  const { definition } = await readVersion(database, { workflowId, number });
  return { ...found, enabled: enabledSince !== null, version: number, definition };
}

export type FoundWorkflow = NonNullable<Awaited<ReturnType<typeof findWorkflow>>>;
