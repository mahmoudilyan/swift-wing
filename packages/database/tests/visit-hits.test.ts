import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { beforeEach, expect, test } from 'vitest';
import {
  addToDoNotContact,
  deleteList,
  deleteSite,
  indexWorkspaceChanges,
  recordVisitHits,
} from '../src/index.ts';
import { sheetRows, siteVisitors, trackedSignals } from '../src/schema/index.ts';
import { createAutomation, define, make } from './automation-fixture.ts';
import { createLeadList } from './lead-list.ts';
import { waitForLockWaits } from './lock-waits.ts';
import { openTestDatabase } from './open-test-database.ts';
import {
  after,
  dayMs,
  inMinutes,
  openSignalWorld,
  sendForm,
  start,
  viewPage,
} from './signal-world.ts';

const database = await openTestDatabase();

beforeEach(async () => {
  await database.update(siteVisitors).set({ pendingSince: null });
});

test('turns a form and three pricing views into one hit, one lead and one workflow', async () => {
  const world = await openSignalWorld(database);
  const { signalId, workflowId } = await world.trackPages();
  const visitorId = randomUUID();
  await world.visit(visitorId, [sendForm('sara@noor.example')]);
  await world.viewPricing(visitorId, 3);

  expect(await world.recordAt(inMinutes(4))).toMatchObject({ taken: 0 });
  expect(await world.recordAt(inMinutes(10))).toEqual({
    ...{ taken: 1, recorded: 1, started: 1, errors: [] },
  });
  await world.viewPricing(visitorId, 1, inMinutes(20));
  for (const minutes of [30, 31, 32]) {
    expect(await world.recordAt(inMinutes(minutes))).toMatchObject({ recorded: 0, errors: [] });
  }

  const [hit, ...others] = await world.listHits(signalId);
  expect(others).toEqual([]);
  expect(hit).toMatchObject({
    companyDomain: 'noor.example',
    companyName: 'Noor Store',
    personName: 'Sara Ali',
    personEmail: 'sara@noor.example',
    facts: { kind: 'page_viewed', path: '/pricing', title: 'Pricing | Acme', times: 3 },
    source: 'form',
    holdReason: null,
    sheetId: world.sheetId,
    happenedAt: inMinutes(2),
  });
  expect(await world.listLeads()).toEqual([
    {
      name: 'Sara Ali',
      company: 'Noor Store',
      work_email: 'sara@noor.example',
      company_domain: 'noor.example',
    },
  ]);
  expect(await world.listEvents()).toMatchObject([{ id: hit?.eventId, rowIds: [hit?.rowId] }]);
  expect(await world.countStarted(workflowId)).toBe(1);
  expect(await world.countStarted(workflowId)).toBe(1);
});

test('counts the views of a company over all its visitors', async () => {
  const world = await openSignalWorld(database);
  const { signalId } = await world.trackPages();
  const [sara, omar] = [randomUUID(), randomUUID()];
  await world.visit(sara, [sendForm('sara@noor.example')]);
  await world.viewPricing(sara, 1);
  await world.visit(omar, [sendForm('omar@noor.example')], inMinutes(1));
  await world.viewPricing(omar, 2, inMinutes(1));

  await Promise.all([world.recordAt(inMinutes(20), 1), world.recordAt(inMinutes(20), 1)]);

  const hits = await world.listHits(signalId);
  expect(hits).toHaveLength(1);
  expect(hits[0]).toMatchObject({ personEmail: 'omar@noor.example', facts: { times: 3 } });
  expect(await world.listLeads()).toHaveLength(1);
});

test('gives one hit when many workers read the same visit', async () => {
  const world = await openSignalWorld(database);
  const { signalId, workflowId } = await world.trackPages();
  const visitorId = randomUUID();
  await world.visit(visitorId, [sendForm('sara@noor.example')]);
  await world.viewPricing(visitorId, 4);

  await Promise.all(Array.from({ length: 6 }, () => world.recordAt(inMinutes(20))));
  await database.update(siteVisitors).set({ pendingSince: start });
  await Promise.all(Array.from({ length: 6 }, () => world.recordAt(inMinutes(21))));

  expect(await world.listHits(signalId)).toHaveLength(1);
  expect(await world.listLeads()).toHaveLength(1);
  expect(await world.countStarted(workflowId)).toBe(1);
});

test('holds the same company back while it rests, and acts again afterwards', async () => {
  const world = await openSignalWorld(database);
  const { signalId, workflowId } = await world.trackForms({ restDays: 7 });
  const visitorId = randomUUID();
  for (const days of [0, 3, 8]) {
    await world.visit(visitorId, [sendForm('sara@noor.example')], after(days * dayMs));
    await world.recordAt(after(days * dayMs + 600_000));
  }

  const hits = await world.listHits(signalId);
  expect(hits.map(({ eventId, holdReason }) => [holdReason, eventId !== null])).toEqual([
    [null, true],
    ['resting', false],
    [null, true],
  ]);
  expect(new Set(hits.map(({ rowId }) => rowId)).size).toBe(1);
  expect(await world.listLeads()).toHaveLength(1);
  expect(await world.listEvents()).toHaveLength(2);
  expect(await world.countStarted(workflowId)).toBe(1);
});

test('acts on one of two people of a company that come in at once', async () => {
  const world = await openSignalWorld(database);
  const { signalId } = await world.trackForms();
  await world.visit(randomUUID(), [sendForm('sara@noor.example')]);
  await world.visit(randomUUID(), [sendForm('omar@noor.example')]);

  await Promise.all([world.recordAt(inMinutes(10), 1), world.recordAt(inMinutes(10), 1)]);

  const hits = await world.listHits(signalId);
  expect(hits.map(({ holdReason }) => holdReason).toSorted()).toEqual([null, 'resting'].toSorted());
  expect(await world.listLeads()).toHaveLength(2);
  expect(await world.listEvents()).toHaveLength(1);
});

test('keeps the daily limit when several workers record at once', async () => {
  const world = await openSignalWorld(database);
  const { signalId } = await world.trackForms({ mostPerDay: 3 });
  for (let index = 0; index < 8; index += 1) {
    await world.visit(randomUUID(), [sendForm(`sara@noor${String(index)}.example`)]);
  }

  await Promise.all(Array.from({ length: 8 }, () => world.recordAt(inMinutes(10), 1)));

  const hits = await world.listHits(signalId);
  expect(hits).toHaveLength(8);
  expect(hits.filter(({ holdReason }) => holdReason === null)).toHaveLength(3);
  expect(hits.filter(({ holdReason }) => holdReason === 'daily_limit')).toHaveLength(5);
  expect(await world.listEvents()).toHaveLength(3);
  await world.visit(randomUUID(), [sendForm('sara@late.example')], after(dayMs));
  expect(await world.recordAt(after(dayMs + 600_000))).toMatchObject({ started: 1 });
});

test('a held lead starts no workflow of its list either', async () => {
  const world = await openSignalWorld(database);
  await world.trackForms({ mostPerDay: 1 });
  const { workspaceId, sheetId } = world;
  const { workflowId } = await createAutomation(database, {
    workspaceId,
    definition: define({ type: 'lead_joins_list', sheetId }, [make.wait()]),
  });
  for (let index = 0; index < 5; index += 1) {
    await world.visit(randomUUID(), [sendForm(`sara@noor${String(index)}.example`)]);
  }

  await world.recordAt(inMinutes(10));

  expect(await world.listLeads()).toHaveLength(5);
  expect(await world.countStarted(workflowId)).toBe(1);
});

test.each([
  ['switched off', { enabledSince: null }],
  ['deleted', { enabledSince: null, deletedAt: start }],
])('records nothing when the signal is %s at the same moment', async (_, change) => {
  const world = await openSignalWorld(database);
  const { signalId } = await world.trackForms();
  await world.visit(randomUUID(), [sendForm('sara@noor.example')]);
  const recording = await database.transaction(async (transaction) => {
    await transaction.update(trackedSignals).set(change).where(eq(trackedSignals.id, signalId));
    const waiting = world.recordAt(inMinutes(10));
    await waitForLockWaits(database, 1);
    return { waiting };
  });

  expect(await recording.waiting).toMatchObject({ taken: 1, recorded: 0, errors: [] });
  expect(await world.listHits(signalId)).toEqual([]);
  expect(await world.listLeads()).toEqual([]);
});

test('finishes a hit before the signal is switched off', async () => {
  const world = await openSignalWorld(database);
  const { signalId } = await world.trackForms();
  await world.visit(randomUUID(), [sendForm('sara@noor.example')]);

  await Promise.all([
    world.recordAt(inMinutes(10)),
    database
      .update(trackedSignals)
      .set({ enabledSince: null })
      .where(eq(trackedSignals.id, signalId)),
  ]);

  const hits = await world.listHits(signalId);
  expect(await world.listEvents()).toHaveLength(hits.length);
  expect(await world.listLeads()).toHaveLength(hits.length);
});

test('does not count what happened before the signal was switched on', async () => {
  const world = await openSignalWorld(database);
  const pages = await world.trackPages({ enabledSince: inMinutes(2) });
  const forms = await world.trackForms({ enabledSince: inMinutes(2) });
  const visitorId = randomUUID();
  await world.visit(visitorId, [sendForm('sara@noor.example')]);
  await world.viewPricing(visitorId, 4);

  expect(await world.recordAt(inMinutes(30))).toMatchObject({ taken: 1, recorded: 0 });
  expect(await world.listHits(pages.signalId)).toEqual([]);
  expect(await world.listHits(forms.signalId)).toEqual([]);
});

test('counts earlier visits once a visitor gives a name', async () => {
  const world = await openSignalWorld(database);
  const { signalId } = await world.trackPages({ enabledSince: after(-30 * dayMs) });
  const visitorId = randomUUID();
  await world.viewPricing(visitorId, 3, after(-10 * dayMs));
  expect(await world.recordAt(after(-9 * dayMs))).toMatchObject({ taken: 0 });

  await world.visit(visitorId, [sendForm('sara@noor.example')]);
  await world.recordAt(inMinutes(10));

  expect(await world.listHits(signalId)).toMatchObject([
    { happenedAt: after(-10 * dayMs + 120_000), createdAt: inMinutes(10), holdReason: null },
  ]);
});

test('uses the lead that is there and never changes its values', async () => {
  const world = await openSignalWorld(database, [
    { name: 'Sara A.', company: 'Noor', work_email: 'Sara@Noor.example' },
    { name: 'Someone', company: 'Other', work_email: 'one@other.example' },
  ]);
  const { signalId } = await world.trackForms();
  await world.visit(randomUUID(), [sendForm('sara@noor.example')]);
  await world.recordAt(inMinutes(10));

  expect(await world.listHits(signalId)).toMatchObject([{ rowId: world.rowIds[0] }]);
  expect(await world.listLeads()).toEqual([
    { name: 'Sara A.', company: 'Noor', work_email: 'Sara@Noor.example' },
    { name: 'Someone', company: 'Other', work_email: 'one@other.example' },
  ]);
});

test('holds back your own company, do not contact and lists you leave out', async () => {
  const world = await openSignalWorld(database);
  const customers = await createLeadList(database, {
    workspaceId: world.workspaceId,
    leads: [{ name: 'Customer', work_email: 'one@customer.example' }],
  });
  await indexWorkspaceChanges(database, { workspaceId: world.workspaceId });
  await addToDoNotContact(database, {
    workspaceId: world.workspaceId,
    leadKeys: [{ kind: 'company_domain', key: 'blocked.example' }],
  });
  const { signalId } = await world.trackForms({ leaveOutSheetIds: [customers.sheetId] });
  for (const domain of ['acme.example', 'blocked.example', 'customer.example', 'new.example']) {
    await world.visit(randomUUID(), [sendForm(`sara@${domain}`)]);
  }
  await world.recordAt(inMinutes(10));

  const hits = await world.listHits(signalId);
  expect(
    Object.fromEntries(hits.map(({ companyDomain, holdReason }) => [companyDomain, holdReason])),
  ).toEqual({
    'acme.example': 'own_company',
    'blocked.example': 'do_not_contact',
    'customer.example': 'left_out',
    'new.example': null,
  });
  expect(await world.listLeads()).toHaveLength(1);
});

test('never makes a company of a free mail address', async () => {
  const world = await openSignalWorld(database);
  const { signalId } = await world.trackForms();
  await world.visit(randomUUID(), [sendForm('sara@gmail.com')]);

  expect(await world.recordAt(inMinutes(10))).toMatchObject({ taken: 0 });
  expect(await world.listHits(signalId)).toEqual([]);
});

test('records nothing for a deleted list or a deleted website', async () => {
  const world = await openSignalWorld(database);
  const { signalId } = await world.trackForms();
  await deleteList(database, { workspaceId: world.workspaceId, sheetId: world.sheetId });
  await world.visit(randomUUID(), [sendForm('sara@noor.example')]);
  expect(await world.recordAt(inMinutes(10))).toMatchObject({ recorded: 0, errors: [] });

  await world.visit(randomUUID(), [sendForm('omar@noor.example')]);
  await deleteSite(database, { workspaceId: world.workspaceId, siteId: world.siteId, at: start });
  expect(await world.recordAt(inMinutes(20))).toMatchObject({ taken: 0 });
  expect(await world.listHits(signalId)).toEqual([]);
});

test('acts again on a lead that was taken out of the list', async () => {
  const world = await openSignalWorld(database);
  const { signalId } = await world.trackForms({ restDays: 0 });
  await world.visit(randomUUID(), [sendForm('sara@noor.example')]);
  await world.recordAt(inMinutes(10));
  await database
    .update(sheetRows)
    .set({ deletedAt: start })
    .where(eq(sheetRows.sheetId, world.sheetId));
  await world.visit(randomUUID(), [sendForm('sara@noor.example')], inMinutes(20));
  await world.recordAt(inMinutes(40));

  const hits = await world.listHits(signalId);
  expect(new Set(hits.map(({ rowId }) => rowId)).size).toBe(2);
  expect(await world.listLeads()).toHaveLength(1);
});

test('starts workflows for any signal and for the one that was chosen, not for others', async () => {
  const world = await openSignalWorld(database);
  const startWith = (signalId: string | null) =>
    define({ type: 'signal_happens', sheetId: null, signalId }, [make.wait()]);
  const { workspaceId } = world;
  const other = await world.trackPages();
  const any = await createAutomation(database, { workspaceId, definition: startWith(null) });
  const chosen = await createAutomation(database, {
    workspaceId,
    definition: startWith(other.signalId),
  });
  const own = await world.trackForms({
    actions: [{ type: 'start_workflow', workflowId: chosen.workflowId }],
  });
  await world.visit(randomUUID(), [sendForm('sara@noor.example', '/contact')]);
  await world.recordAt(inMinutes(10));

  expect(await world.countStarted(own.workflowId)).toBe(1);
  expect(await world.countStarted(any.workflowId)).toBe(1);
  expect(await world.countStarted(chosen.workflowId)).toBe(1);
  expect(await world.countStarted(other.workflowId)).toBe(0);
});

test('keeps a visit for later when it could not be recorded', async () => {
  const world = await openSignalWorld(database);
  const { signalId } = await world.trackForms();
  await world.trackPages();
  await database.execute(`create function refuse_hits() returns trigger language plpgsql as
    $$ begin raise exception 'refused'; end $$`);
  await database.execute(`create trigger refuse before insert on signal_hits
    for each row execute function refuse_hits()`);
  await world.visit(randomUUID(), [sendForm('sara@noor.example'), viewPage('/pricing', start)]);

  const failed = await world.recordAt(inMinutes(10));
  await database.execute('drop trigger refuse on signal_hits');

  expect(failed).toMatchObject({ taken: 1, recorded: 0 });
  expect(failed.errors).toHaveLength(1);
  expect(await world.listLeads()).toEqual([]);
  expect(await recordVisitHits(database, { at: inMinutes(11), limit: 5 })).toMatchObject({
    recorded: 1,
    errors: [],
  });
  expect(await world.listHits(signalId)).toHaveLength(1);
});
