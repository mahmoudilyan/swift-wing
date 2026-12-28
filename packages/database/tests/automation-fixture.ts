import { randomUUID } from 'node:crypto';
import type {
  IfElseStep,
  LeafStep,
  WorkflowDefinition,
  WorkflowRule,
  WorkflowStart,
  WorkflowStep,
} from '@swift-wing/shared';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { Database } from '../src/create-database.ts';
import {
  activateEnrollments,
  beginRun,
  createWorkflow,
  deliverNextEvent,
  listLookupGroups,
  openStep,
  recordEvents,
  startLookupRun,
  switchWorkflow,
  takeRows,
} from '../src/index.ts';
import type { StepOptions } from '../src/index.ts';
import { usageMonth } from '../src/queries/usage.ts';
import { lookups, workflowEnrollments, workflowStepResults } from '../src/schema/index.ts';
import { finishRow } from './enriched-list.ts';
import type { LeadResult } from './enriched-list.ts';

export const everyPlatform = ['linkedin', 'meta', 'google_ads', 'hubspot', 'slack'] as const;

type StepOf<Type extends LeafStep['type']> = Extract<LeafStep, { type: Type }>;

const id = () => ({ id: randomUUID() });

export const make = {
  find: (output: StepOf<'find'>['output'] = 'work_email', skipWhenFilled = true): LeafStep => ({
    ...id(),
    type: 'find',
    output,
    inputs: {
      name: { kind: 'field', field: 'name' },
      company: { kind: 'field', field: 'company' },
    },
    skipWhenFilled,
  }),
  wait: (
    until: StepOf<'wait'>['until'] = { kind: 'duration', amount: 3, unit: 'days' },
  ): LeafStep => ({ ...id(), type: 'wait', until }),
  hubspot: (): LeafStep => ({
    ...id(),
    type: 'send_to_hubspot',
    mapping: [
      {
        property: 'email',
        label: 'Email',
        source: { kind: 'field', field: 'work_email' },
        fixed: null,
      },
    ],
  }),
  slack: (each: 'lead' | 'group' = 'lead'): LeafStep => ({
    ...id(),
    type: 'post_to_slack',
    channel: { id: 'C1', name: 'sales' },
    each,
    message: 'New lead {{company}}',
  }),
  webhook: (url = 'https://hooks.example.com/in'): LeafStep => ({
    ...id(),
    type: 'call_webhook',
    url,
  }),
  audience: (audienceId: string, removeWhenLeft = false): LeafStep => ({
    ...id(),
    type: 'add_to_audience',
    audienceId,
    removeWhenLeft,
  }),
  addTo: (sheetId: string): LeafStep => ({ ...id(), type: 'change_list', action: 'add', sheetId }),
  takeOut: (sheetId: string): LeafStep => ({
    ...id(),
    type: 'change_list',
    action: 'take_out',
    sheetId,
  }),
  rule: (change: Partial<WorkflowRule> = {}): WorkflowRule => ({
    ...id(),
    field: { kind: 'field', field: 'job_title' },
    operator: 'is_not',
    value: { kind: 'state', state: 'empty' },
    ...change,
  }),
  ifElse: (
    rules: WorkflowRule[],
    yes: WorkflowStep[] = [],
    no: WorkflowStep[] = [],
  ): IfElseStep => ({
    ...id(),
    type: 'if_else',
    join: 'and',
    rules,
    yes,
    no,
  }),
  daily: (sheetId: string, leads: 'all' | 'new' = 'all', time = '06:00'): WorkflowStart => ({
    type: 'schedule',
    sheetId,
    every: { unit: 'day' },
    time,
    leads,
  }),
};

export function define(
  start: WorkflowStart,
  steps: WorkflowStep[],
  timeZone = 'UTC',
): WorkflowDefinition {
  return { schema: 1, timeZone, start, steps };
}

export async function createAutomation(
  database: Database,
  {
    workspaceId,
    definition,
    name = 'New leads',
    isOn = true,
  }: { workspaceId: string; definition: WorkflowDefinition; name?: string; isOn?: boolean },
) {
  const workflowId = randomUUID();
  const reference = { workspaceId, workflowId };
  await createWorkflow(database, {
    workspaceId,
    userId: 'user_1',
    requestId: workflowId,
    name,
    definition,
  });
  if (isOn) {
    await switchWorkflow(database, { ...reference, enabled: true, findProblems: () => [] });
  }
  return reference;
}

export function joinList(
  database: Database,
  list: { workspaceId: string; sheetId: string; rowIds: readonly string[] },
) {
  const { workspaceId, sheetId, rowIds } = list;
  return database.transaction((transaction) =>
    recordEvents(transaction, [{ kind: 'lead_joined_list', workspaceId, sheetId, rowIds }]),
  );
}

export async function deliverEvents(database: Database, at = new Date()) {
  const handled = [];
  for (;;) {
    const event = await deliverNextEvent(database, { at });
    if (event.status === 'none') {
      return handled;
    }
    handled.push(event);
  }
}

export function listEnrollments(database: Database, workflowId: string) {
  return database
    .select()
    .from(workflowEnrollments)
    .where(eq(workflowEnrollments.workflowId, workflowId))
    .orderBy(asc(workflowEnrollments.createdAt), asc(workflowEnrollments.id));
}

export function listResults(database: Database, workflowId: string) {
  return database
    .select()
    .from(workflowStepResults)
    .where(eq(workflowStepResults.workflowId, workflowId))
    .orderBy(asc(workflowStepResults.enteredAt), asc(workflowStepResults.id));
}

export async function openSteps(
  database: Database,
  workflowId: string,
  { at = new Date(), platformsSetUp = everyPlatform }: Partial<StepOptions> = {},
) {
  await activateEnrollments(database, { at, limit: 5000 });
  const active = await database
    .select({ id: workflowEnrollments.id })
    .from(workflowEnrollments)
    .where(
      and(
        eq(workflowEnrollments.workflowId, workflowId),
        inArray(workflowEnrollments.status, ['active']),
      ),
    )
    .orderBy(asc(workflowEnrollments.id));
  return Promise.all(
    active.map(({ id: enrollmentId }) => openStep(database, { enrollmentId, at, platformsSetUp })),
  );
}

export function countByStatus(enrollments: readonly { status: string }[]) {
  const counts: Record<string, number> = {};
  for (const { status } of enrollments) {
    counts[status] = (counts[status] ?? 0) + 1;
  }
  return counts;
}

export async function startLookups(database: Database, workflowId: string, at = new Date()) {
  const later = new Date(at.getTime() + 6000);
  const groups = await listLookupGroups(database, { at: later });
  const started = [];
  for (const group of groups.filter((candidate) => candidate.workflowId === workflowId)) {
    started.push(await startLookupRun(database, { ...group, at: later }));
  }
  return started.flatMap(({ runIds }) => runIds);
}

export async function answerRun(
  database: Database,
  run: { workspaceId: string; runId: string },
  answerFor: (rowId: string) => LeadResult,
) {
  let answered = 0;
  await beginRun(database, run);
  for (;;) {
    const taken = await takeRows(database, { ...run, openRowIds: [], limit: 25, at: new Date() });
    if (taken.kind !== 'rows') {
      break;
    }
    for (const { rowId } of taken.rows) {
      await finishRow(database, { ...run, rowId }, answerFor(rowId));
      answered += 1;
    }
  }
  await database.update(lookups).set({ usageMonth: usageMonth(new Date()) });
  return answered;
}
