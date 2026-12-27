import { randomUUID } from 'node:crypto';
import { eq, notInArray, sql } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  activateEnrollments,
  deliverNextEvent,
  recordEvents,
  saveWorkflow,
  startByHand,
  startNextSchedule,
  switchWorkflow,
  wakeOverdue,
} from '../src/index.ts';
import {
  events,
  sheetRows,
  sheets,
  workflowBatches,
  workflowEnrollments,
  workflows,
  workspaces,
} from '../src/schema/index.ts';
import {
  countByStatus,
  createAutomation,
  define,
  deliverEvents,
  joinList,
  listEnrollments,
  make,
} from './automation-fixture.ts';
import { createLeadList, createWorkspace } from './lead-list.ts';
import type { TestLead } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';
import { takeFirst } from './take-first.ts';

const database = await openTestDatabase();
const minute = 60_000;

function createLeads(total: number): TestLead[] {
  return Array.from({ length: total }, (_, index) => ({ name: `Lead ${String(index)}` }));
}

async function createListening({
  leads = 3,
  isOn = true,
  depth = 0,
}: { leads?: number; isOn?: boolean; depth?: number } = {}) {
  const workspaceId = await createWorkspace(database);
  const list = await createLeadList(database, { workspaceId, leads: createLeads(leads) });
  const definition = define({ type: 'lead_joins_list', sheetId: list.sheetId }, [make.wait()]);
  const workflow = await createAutomation(database, { workspaceId, definition, isOn });
  const cause = { workflowId: randomUUID(), stepId: randomUUID(), depth: depth - 1 };
  async function join(rowIds: readonly string[] = list.rowIds) {
    await database.transaction((transaction) =>
      recordEvents(transaction, [
        {
          kind: 'lead_joined_list',
          workspaceId,
          sheetId: list.sheetId,
          rowIds,
          ...(depth === 0 ? {} : { cause }),
        },
      ]),
    );
  }
  return { ...workflow, list, definition, join };
}

async function breakDelivery() {
  await database.execute(sql`create function break_off() returns trigger language plpgsql as $$
    begin raise exception 'broken'; end $$`);
  await database.execute(sql`create trigger break_off after update of delivered_at on events
    for each row when (new.delivered_at is not null) execute function break_off()`);
  return () => database.execute(sql`drop function break_off() cascade`);
}

test('starts each lead once when 20 dispatchers deliver at the same time', async () => {
  const { workflowId, list, join } = await createListening({ leads: 40 });
  for (let start = 0; start < 40; start += 4) {
    await join(list.rowIds.slice(start, start + 8));
  }

  await Promise.all(Array.from({ length: 20 }, () => deliverEvents(database)));

  const started = await listEnrollments(database, workflowId);
  expect(new Set(started.map(({ rowId }) => rowId)).size).toBe(40);
  expect(started).toHaveLength(40);
});

test('starts nobody twice when an event is delivered a second time', async () => {
  const { workflowId, join } = await createListening();
  await join();
  await deliverEvents(database);
  await database
    .update(workflowEnrollments)
    .set({ status: 'finished', finishedAt: new Date() })
    .where(eq(workflowEnrollments.workflowId, workflowId));
  await database.update(events).set({ deliveredAt: null });

  await deliverEvents(database);

  expect(await listEnrollments(database, workflowId)).toHaveLength(3);
});

test('starts everybody or nobody when delivering breaks off, and tries again later', async () => {
  const { workflowId, list } = await createListening();
  await joinList(database, list);
  const at = new Date();
  const repair = await breakDelivery();

  const broken = await deliverNextEvent(database, { at });
  expect(broken.status).toBe('retry');
  expect(await listEnrollments(database, workflowId)).toEqual([]);
  expect(await deliverNextEvent(database, { at })).toEqual({ status: 'none' });

  await repair();
  const later = new Date(at.getTime() + minute + 1000);
  expect(await deliverNextEvent(database, { at: later })).toMatchObject({
    status: 'delivered',
    started: 3,
  });
  expect(await listEnrollments(database, workflowId)).toHaveLength(3);
});

test('gives up on an event after 10 tries', async () => {
  const { workspaceId, list } = await createListening();
  const [event] = await database
    .insert(events)
    .values({ workspaceId, kind: 'lead_left_list', sheetId: list.sheetId, rowIds: list.rowIds })
    .returning({ id: events.id });
  const repair = await breakDelivery();
  const statuses = [];
  let at = Date.now() + minute;
  for (let tries = 0; tries < 11; tries += 1) {
    const { status } = await deliverNextEvent(database, { at: new Date(at) });
    statuses.push(status);
    at += 2 ** tries * minute;
  }
  await repair();

  expect(statuses).toEqual([...Array.from({ length: 9 }, () => 'retry'), 'failed', 'none']);
  const [saved] = await database
    .select()
    .from(events)
    .where(eq(events.id, event?.id ?? ''));
  expect(saved).toMatchObject({ attempts: 10, deliveredAt: null });
});

test('never starts a lead that joined while the workflow was off', async () => {
  const { join, ...reference } = await createListening({ isOn: false });
  const turn = (enabled: boolean) =>
    switchWorkflow(database, { ...reference, enabled, findProblems: () => [] });
  await join();
  await turn(true);
  await deliverEvents(database);
  expect(await listEnrollments(database, reference.workflowId)).toEqual([]);

  await join();
  await turn(false);
  await turn(true);
  await deliverEvents(database);
  expect(await listEnrollments(database, reference.workflowId)).toEqual([]);

  await join();
  await deliverEvents(database);
  expect(await listEnrollments(database, reference.workflowId)).toHaveLength(3);
});

test('stops at depth 5 and ignores what the workflow itself caused', async () => {
  const deep = await createListening({ depth: 5 });
  await deep.join();
  expect((await deliverEvents(database)).map(({ status }) => status)).toEqual(['too_deep']);
  const allowed = await createListening({ depth: 4 });
  await allowed.join();
  await deliverEvents(database);
  const { workspaceId, workflowId, list } = allowed;
  await database.transaction((transaction) =>
    recordEvents(transaction, [
      {
        kind: 'lead_joined_list',
        workspaceId,
        sheetId: list.sheetId,
        rowIds: list.rowIds,
        cause: { workflowId, stepId: randomUUID(), depth: 0 },
      },
    ]),
  );
  await deliverEvents(database);

  expect(await listEnrollments(database, deep.workflowId)).toEqual([]);
  const batches = await database
    .select({ depth: workflowBatches.depth, leadCount: workflowBatches.leadCount })
    .from(workflowBatches)
    .where(eq(workflowBatches.workflowId, workflowId));
  expect(batches).toEqual([{ depth: 4, leadCount: 3 }]);
});

test('starts nobody from another workspace, a deleted lead, list or workspace', async () => {
  const { workspaceId, workflowId, list, join } = await createListening();
  const other = await createWorkspace(database);
  await joinList(database, { ...list, workspaceId: other });
  await list.remove(0);
  await join();
  await deliverEvents(database);
  expect(await listEnrollments(database, workflowId)).toHaveLength(2);

  await database
    .update(workflowEnrollments)
    .set({ status: 'finished', finishedAt: new Date() })
    .where(eq(workflowEnrollments.workflowId, workflowId));
  await join();
  await database.update(sheets).set({ deletedAt: new Date() }).where(eq(sheets.id, list.sheetId));
  await deliverEvents(database);
  await join();
  await database
    .update(workspaces)
    .set({ deletedAt: new Date() })
    .where(eq(workspaces.id, workspaceId));

  expect(await deliverEvents(database)).toEqual([]);
  expect(await listEnrollments(database, workflowId)).toHaveLength(2);
});

test.each([
  ['value_found', 'work_email', 'verified', { verifiedOnly: true }, 1],
  ['value_found', 'work_email', 'unverified', { verifiedOnly: true }, 0],
  ['value_found', 'work_email', 'unverified', { verifiedOnly: false }, 1],
  ['value_found', 'phone_number', null, { verifiedOnly: false }, 0],
] as const)('%s of %s, %s, with %j', async (kind, output, verification, option, total) => {
  const workspaceId = await createWorkspace(database);
  const { sheetId, rowIds } = await createLeadList(database, { workspaceId, leads: [{}] });
  const { workflowId } = await createAutomation(database, {
    workspaceId,
    definition: define({ type: kind, output: 'work_email', sheetId: null, ...option }, [
      make.wait(),
    ]),
  });
  await database.transaction((transaction) =>
    recordEvents(transaction, [
      { kind, output, verification, workspaceId, sheetId, rowIds, runId: randomUUID() },
    ]),
  );

  await deliverEvents(database);

  expect(await listEnrollments(database, workflowId)).toHaveLength(total);
});

test('does not start a lead again while it is on its way, and forgets its old failure', async () => {
  const { workflowId, join } = await createListening({ leads: 2 });
  await join();
  await deliverEvents(database);
  const [first] = await listEnrollments(database, workflowId);
  await database
    .update(workflowEnrollments)
    .set({ status: 'stopped', finishedAt: new Date() })
    .where(eq(workflowEnrollments.id, first?.id ?? ''));

  await join();
  await deliverEvents(database);

  expect(countByStatus(await listEnrollments(database, workflowId))).toEqual({
    cancelled: 1,
    queued: 2,
  });
});

async function createScheduled(leads: 'all' | 'new', time = '06:00', timeZone = 'Europe/London') {
  const workspaceId = await createWorkspace(database);
  const list = await createLeadList(database, { workspaceId, leads: createLeads(2) });
  const workflow = await createAutomation(database, {
    workspaceId,
    definition: define(make.daily(list.sheetId, leads, time), [make.wait()], timeZone),
  });
  const setNext = (nextStartAt: string) =>
    database
      .update(workflows)
      .set({ nextStartAt: new Date(nextStartAt) })
      .where(eq(workflows.id, workflow.workflowId));
  const finishAll = () =>
    database
      .update(workflowEnrollments)
      .set({ status: 'finished', finishedAt: new Date() })
      .where(eq(workflowEnrollments.workflowId, workflow.workflowId));
  const run = async (at: string) => {
    const results = await Promise.all(
      Array.from({ length: 4 }, () =>
        startNextSchedule(database, { at: new Date(at), exceptIds: [] }),
      ),
    );
    return results.flatMap((result) =>
      result?.workflowId === workflow.workflowId ? [result.started] : [],
    );
  };
  const readNext = async () => {
    const [saved] = await database
      .select({ nextStartAt: workflows.nextStartAt })
      .from(workflows)
      .where(eq(workflows.id, workflow.workflowId));
    return saved?.nextStartAt?.toISOString();
  };
  const save = (baseVersion: number, time: string) =>
    saveWorkflow(database, {
      ...workflow,
      userId: 'user_1',
      baseVersion,
      definition: define(make.daily(list.sheetId, leads, time), [make.wait()], timeZone),
      findProblems: () => [],
    });
  return { ...workflow, list, setNext, run, finishAll, readNext, save };
}

test('starts a schedule once, however many dispatchers look, over both clock changes', async () => {
  const schedule = await createScheduled('all');
  const days = [
    ['2026-03-28T06:00:00.000Z', '2026-03-29T05:00:00.000Z'],
    ['2026-10-24T05:00:00.000Z', '2026-10-25T06:00:00.000Z'],
  ] as const;

  for (const [due, next] of days) {
    await schedule.setNext(due);
    expect(await schedule.run(new Date(Date.parse(due) - 1).toISOString())).toEqual([]);
    expect(await schedule.run(due)).toEqual([2]);
    expect(await schedule.readNext()).toBe(next);
    await schedule.finishAll();
  }
});

test('still starts what was due when somebody saves first, unless the schedule changed', async () => {
  const schedule = await createScheduled('all');
  const due = new Date(Date.now() - 5000).toISOString();
  await schedule.setNext(due);

  expect(await schedule.save(1, '06:00')).toMatchObject({ status: 'saved', version: 2 });
  expect(await schedule.readNext()).toBe(due);
  expect(await schedule.save(2, '07:30')).toMatchObject({ status: 'saved', version: 3 });
  expect(Date.parse((await schedule.readNext()) ?? '')).toBeGreaterThan(Date.now());
});

test('starts a daily schedule once after 3 days without a worker', async () => {
  const schedule = await createScheduled('all');
  await schedule.setNext('2026-12-01T06:00:00Z');

  expect(await schedule.run('2026-12-03T09:00:00Z')).toEqual([2]);
  expect(await schedule.run('2026-12-03T09:00:00Z')).toEqual([]);
  expect(await schedule.readNext()).toBe('2026-12-04T06:00:00.000Z');
  const batches = await database
    .select({ scheduledFor: workflowBatches.scheduledFor })
    .from(workflowBatches)
    .where(eq(workflowBatches.workflowId, schedule.workflowId));
  expect(batches).toEqual([{ scheduledFor: new Date('2026-12-03T06:00:00Z') }]);
});

test('starts only new leads, also those of an import that was still running last time', async () => {
  const schedule = await createScheduled('new');
  await schedule.setNext('2028-03-01T06:00:00Z');
  expect(await schedule.run('2028-03-01T06:00:00Z')).toEqual([0]);
  const { sheetId } = schedule.list;
  const [added] = await database
    .insert(sheetRows)
    .values({ sheetId, position: 9, createdAt: new Date('2028-03-01T05:55:00Z') })
    .returning({ id: sheetRows.id });

  expect(await schedule.run('2028-03-02T06:00:00Z')).toEqual([1]);
  await schedule.finishAll();
  expect(await schedule.run('2028-03-03T06:00:00Z')).toEqual([0]);
  const [enrollment] = await listEnrollments(database, schedule.workflowId);
  expect(enrollment?.rowId).toBe(added?.id);
});

test('goes on with the next schedule when one is broken', async () => {
  const broken = await createScheduled('all');
  const working = await createScheduled('all');
  await broken.setNext('2026-12-01T06:00:00Z');
  await working.setNext('2026-12-01T06:00:01Z');
  await database
    .update(workflows)
    .set({ currentVersion: 99 })
    .where(eq(workflows.id, broken.workflowId));
  const at = new Date('2026-12-01T07:00:00Z');

  const others = await database
    .select({ id: workflows.id })
    .from(workflows)
    .where(notInArray(workflows.id, [broken.workflowId, working.workflowId]));
  const exceptIds = others.map(({ id }) => id);
  const first = await startNextSchedule(database, { at, exceptIds });
  const second = await startNextSchedule(database, {
    at,
    exceptIds: [...exceptIds, broken.workflowId],
  });

  expect(first).toMatchObject({ workflowId: broken.workflowId, started: 0 });
  expect(first?.error).toBeInstanceOf(Error);
  expect(second).toEqual({ workflowId: working.workflowId, started: 2 });
  await database.delete(workflows).where(eq(workflows.id, broken.workflowId));
});

test('starts leads by hand once for each request', async () => {
  const workspaceId = await createWorkspace(database);
  const list = await createLeadList(database, { workspaceId, leads: createLeads(4) });
  await list.remove(3);
  const definition = define({ type: 'by_hand', sheetId: null }, [make.wait()]);
  const { workflowId } = await createAutomation(database, { workspaceId, definition });
  const request = {
    workspaceId,
    workflowId,
    requestId: randomUUID(),
    sheetId: list.sheetId,
    rowIds: [...list.rowIds, takeFirst(list.rowIds)],
  };

  const results = await Promise.all(
    Array.from({ length: 5 }, () => startByHand(database, request)),
  );
  expect(results).toEqual(
    Array.from({ length: 5 }, () => ({ status: 'started', started: 3, skipped: 1 })),
  );
  expect(await startByHand(database, { ...request, requestId: randomUUID() })).toEqual({
    status: 'started',
    started: 0,
    skipped: 4,
  });
  expect(await startByHand(database, { ...request, workspaceId: randomUUID() })).toEqual({
    status: 'not_found',
  });
});

test('refuses to start by hand a workflow that is off, has another start or another list', async () => {
  const workspaceId = await createWorkspace(database);
  const { sheetId, rowIds } = await createLeadList(database, { workspaceId, leads: [{}] });
  const steps = [make.wait()];
  const start = async (definition: ReturnType<typeof define>, isOn: boolean) => {
    const workflow = await createAutomation(database, { workspaceId, definition, isOn });
    const request = { ...workflow, requestId: randomUUID(), sheetId, rowIds };
    return (await startByHand(database, request)).status;
  };

  expect(await start(define({ type: 'by_hand', sheetId }, steps), false)).toBe('off');
  expect(await start(define({ type: 'by_hand', sheetId: randomUUID() }, steps), true)).toBe(
    'other_list',
  );
  expect(await start(define({ type: 'lead_joins_list', sheetId }, steps), true)).toBe(
    'not_by_hand',
  );
});

test('takes workspaces in turn, and each lead once', async () => {
  const busy = await createListening({ leads: 6 });
  const quiet = await createListening({ leads: 2 });
  await database
    .update(workflowEnrollments)
    .set({ status: 'cancelled', finishedAt: new Date() })
    .where(eq(workflowEnrollments.status, 'queued'));
  await busy.join();
  await quiet.join();
  await deliverEvents(database);
  const at = new Date();

  const chosen = await activateEnrollments(database, { at, limit: 4 });
  const active = await listEnrollments(database, quiet.workflowId);
  expect(countByStatus(active)).toEqual({ active: 2 });
  expect(chosen).toHaveLength(4);

  const rest = await Promise.all(
    Array.from({ length: 5 }, () => activateEnrollments(database, { at, limit: 100 })),
  );
  expect(rest.flat()).toHaveLength(4);
  expect(new Set([...chosen, ...rest.flat()]).size).toBe(8);
});

test('wakes a lead whose signal was lost, once in 10 minutes', async () => {
  const { join, workflowId } = await createListening({ leads: 1 });
  await join();
  await deliverEvents(database);
  const at = new Date();
  await activateEnrollments(database, { at, limit: 100 });
  const wakeAfter = async (minutes: number) => {
    const woken = await wakeOverdue(database, {
      at: new Date(at.getTime() + minutes * minute),
      limit: 1000,
    });
    const own = (await listEnrollments(database, workflowId)).map(({ id }) => id);
    return woken.filter((id) => own.includes(id)).length;
  };

  expect(await wakeAfter(1)).toBe(0);
  expect(await wakeAfter(3)).toBe(1);
  expect(await wakeAfter(4)).toBe(0);
  expect(await wakeAfter(16)).toBe(1);
});
