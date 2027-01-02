import { emptyLeadView } from '@swift-wing/shared';
import type { Lead, LeadPage, LiveLeads } from '@swift-wing/shared';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createListStore, saveFailure } from './create-list-store.ts';
import type { ListApi } from './list-api.ts';
import { idOf, makeHead, makeLead, makeList, makeRun } from './list-fixture.ts';
import { draftKey, findLeadAt } from './list-state.ts';

const emailColumn = idOf(2, 3);
const nameColumn = idOf(2, 1);
const search = { ...emptyLeadView, search: 'logistics' };

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

function makePage(offset: number, limit: number, matchCount = 500): LeadPage {
  const length = Math.max(0, Math.min(limit, matchCount - offset));
  return { leads: Array.from({ length }, (_, index) => makeLead(offset + index)), matchCount };
}

function makeLive(change: Partial<LiveLeads> = {}): LiveLeads {
  const { build, columns, leadCount, runBar, signalLeadCount, usage } = makeHead();
  return { build, columns, leadCount, runBar, signalLeadCount, usage, leads: [], ...change };
}

function openStore(change: Partial<ListApi> = {}, loaded = makeList()) {
  const api = {
    loadRows: vi.fn<ListApi['loadRows']>(({ limit, offset }) =>
      Promise.resolve(makePage(offset, limit)),
    ),
    loadLive: vi.fn<ListApi['loadLive']>(() => Promise.resolve(makeLive())),
    saveCell: vi.fn<ListApi['saveCell']>(({ value }) =>
      Promise.resolve({
        value: { lead: makeLead(0, { values: { 1: value } }), isDateDeleted: false },
      }),
    ),
    ...change,
  };
  const store = createListStore(api, loaded);
  return { api, store };
}

function hold<Value>() {
  const { promise, resolve } = Promise.withResolvers<Value>();
  return { promise, resolve };
}

test('loads the part of the list that is on the screen, once', async () => {
  const { api, store } = openStore();
  store.show({ first: 0, last: 40 });
  await vi.advanceTimersByTimeAsync(100);
  expect(api.loadRows).not.toHaveBeenCalled();

  store.show({ first: 390, last: 430 });
  await vi.advanceTimersByTimeAsync(100);
  expect(vi.mocked(api.loadRows).mock.calls.map(([{ offset }]) => offset)).toEqual([200, 400]);
  expect(findLeadAt(store.getState(), 499)?.number).toBe(500);
});

test('scrolling on gives up what is no longer on the screen', async () => {
  const signals: AbortSignal[] = [];
  const { store } = openStore({
    loadRows: ({ limit, offset }, signal) => {
      signals.push(signal);
      return offset === 200
        ? new Promise(() => undefined)
        : Promise.resolve(makePage(offset, limit));
    },
  });
  store.show({ first: 210, last: 250 });
  await vi.advanceTimersByTimeAsync(100);
  store.show({ first: 410, last: 450 });
  await vi.advanceTimersByTimeAsync(100);

  expect(signals.map(({ aborted }) => aborted)).toEqual([true, false]);
  expect(findLeadAt(store.getState(), 420)?.number).toBe(421);
});

test('keeps the old rows until a new view has its first ones', async () => {
  const answer = hold<LeadPage>();
  const { store } = openStore({ loadRows: () => answer.promise });
  store.changeView(search);
  expect(store.getState()).toMatchObject({ isChangingView: true, view: emptyLeadView });
  expect(findLeadAt(store.getState(), 0)?.number).toBe(1);

  answer.resolve({ leads: [makeLead(7)], matchCount: 1 });
  await vi.advanceTimersByTimeAsync(0);
  expect(store.getState()).toMatchObject({ isChangingView: false, view: search, matchCount: 1 });
  expect(findLeadAt(store.getState(), 0)?.number).toBe(8);
});

test('going back to the view on the screen stops the change', async () => {
  const { store } = openStore({ loadRows: () => new Promise(() => undefined) });
  store.changeView(search);
  store.changeView(emptyLeadView);
  await vi.advanceTimersByTimeAsync(0);

  expect(store.getState()).toMatchObject({ isChangingView: false, view: emptyLeadView });
});

test('says when leads did not load, and loads them on request', async () => {
  let isDown = true;
  const { store } = openStore({
    loadRows: ({ limit, offset }) => Promise.resolve(isDown ? undefined : makePage(offset, limit)),
  });
  store.changeView(search);
  await vi.advanceTimersByTimeAsync(0);
  expect(store.getState().hasLoadFailed).toBe(true);

  isDown = false;
  store.retryLoading(search);
  await vi.advanceTimersByTimeAsync(0);
  expect(store.getState()).toMatchObject({ hasLoadFailed: false, view: search });
});

test('asks every second while a run goes on and every 15 seconds otherwise', async () => {
  const running = { runs: [makeRun()], leadCount: 120, doneCount: 15 };
  let runBar: LiveLeads['runBar'] = running;
  const { api, store } = openStore(
    { loadLive: vi.fn(() => Promise.resolve(makeLive({ runBar }))) },
    makeList({ head: makeHead({ runBar: running }) }),
  );
  store.start();
  await vi.advanceTimersByTimeAsync(3000);
  expect(api.loadLive).toHaveBeenCalledTimes(3);

  runBar = { ...running, runs: [makeRun({ status: 'finished' })] };
  await vi.advanceTimersByTimeAsync(15_000);
  expect(api.loadLive).toHaveBeenCalledTimes(4);
  await vi.advanceTimersByTimeAsync(5000);
  expect(api.loadLive).toHaveBeenCalledTimes(5);
  store.stop();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(api.loadLive).toHaveBeenCalledTimes(5);
});

test('waits longer after every failure and says so after the third', async () => {
  let isDown = true;
  const { api, store } = openStore({
    loadLive: vi.fn(() => Promise.resolve(isDown ? undefined : makeLive())),
  });
  store.start();
  await vi.advanceTimersByTimeAsync(15_000 + 2000);
  expect(api.loadLive).toHaveBeenCalledTimes(2);
  expect(store.getState().isOutdated).toBe(false);
  await vi.advanceTimersByTimeAsync(4000);
  expect(store.getState().isOutdated).toBe(true);

  isDown = false;
  await vi.advanceTimersByTimeAsync(8000);
  expect(store.getState().isOutdated).toBe(false);
  store.stop();
});

test('does not ask while the page is hidden, and at once when it is back', async () => {
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  const { api, store } = openStore();
  store.start();
  await vi.advanceTimersByTimeAsync(120_000);
  expect(api.loadLive).not.toHaveBeenCalled();

  visibility.mockReturnValue('visible');
  document.dispatchEvent(new Event('visibilitychange'));
  await vi.advanceTimersByTimeAsync(0);
  expect(api.loadLive).toHaveBeenCalledOnce();
  store.stop();
  visibility.mockRestore();
});

test('a fresh answer replaces the leads on the screen and keeps the rest as they were', async () => {
  const found = makeLead(3, { values: { 1: 'Lead 4', 3: 'lead@example.com' } });
  const { api, store } = openStore({
    loadLive: vi.fn(() => Promise.resolve(makeLive({ leads: [found, makeLead(4)] }))),
  });
  const before = findLeadAt(store.getState(), 4);
  store.show({ first: 3, last: 4 });
  await store.refresh();

  expect(vi.mocked(api.loadLive).mock.calls.at(0)?.[0]).toEqual([idOf(1, 4), idOf(1, 5)]);
  expect(findLeadAt(store.getState(), 3)).toEqual(found);
  expect(findLeadAt(store.getState(), 4)).toBe(before);
});

test('leads that people searches add appear at the end', async () => {
  const { api, store } = openStore({
    loadLive: () => Promise.resolve(makeLive({ leadCount: 520 })),
    loadRows: vi.fn<ListApi['loadRows']>(({ limit, offset }) =>
      Promise.resolve(makePage(offset, limit, 520)),
    ),
  });
  store.show({ first: 480, last: 499 });
  await vi.advanceTimersByTimeAsync(100);
  await store.refresh();
  store.show({ first: 490, last: 519 });
  await vi.advanceTimersByTimeAsync(100);

  expect(store.getState().matchCount).toBe(520);
  expect(findLeadAt(store.getState(), 519)?.number).toBe(520);
  expect(vi.mocked(api.loadRows)).toHaveBeenCalled();
});

test('leads that are added take their place in a sorted list', async () => {
  let isAdded = false;
  const sorted = { ...emptyLeadView, sort: { key: 1, direction: 'asc' } } as const;
  const { api, store } = openStore(
    {
      loadLive: () => Promise.resolve(makeLive({ leadCount: isAdded ? 3 : 2 })),
      loadRows: vi.fn<ListApi['loadRows']>(() =>
        Promise.resolve({ leads: [makeLead(2), makeLead(0), makeLead(1)], matchCount: 3 }),
      ),
    },
    makeList({
      head: makeHead({ leadCount: 2 }),
      page: { leads: [makeLead(0), makeLead(1)], matchCount: 2 },
      view: sorted,
    }),
  );
  store.show({ first: 0, last: 20 });
  await store.refresh();
  await vi.advanceTimersByTimeAsync(100);
  expect(api.loadRows).not.toHaveBeenCalled();

  isAdded = true;
  await store.refresh();
  await vi.advanceTimersByTimeAsync(100);
  expect(findLeadAt(store.getState(), 0)?.number).toBe(3);
  expect(store.getState().matchCount).toBe(3);
  await store.refresh();
  await vi.advanceTimersByTimeAsync(100);
  expect(api.loadRows).toHaveBeenCalledOnce();
});

test('leads that somebody else deletes leave the screen', async () => {
  const { store } = openStore({
    loadLive: () => Promise.resolve(makeLive({ leadCount: 120 })),
    loadRows: ({ limit, offset }) => Promise.resolve(makePage(offset, limit, 120)),
  });
  store.show({ first: 210, last: 250 });
  await vi.advanceTimersByTimeAsync(100);
  await store.refresh();
  await vi.advanceTimersByTimeAsync(100);

  expect(store.getState().matchCount).toBe(120);
  expect(findLeadAt(store.getState(), 119)?.number).toBe(120);
  expect(findLeadAt(store.getState(), 120)).toBeUndefined();
});

test('shows an edit at once and an older answer never brings the old value back', async () => {
  const live = hold<LiveLeads>();
  const { store } = openStore({ loadLive: () => live.promise });
  const refreshed = store.refresh();
  const saved = store.saveCell({ leadId: idOf(1, 1), columnId: nameColumn, value: 'Ada' });
  expect(store.getState().drafts.get(draftKey(idOf(1, 1), nameColumn))?.value).toBe('Ada');

  expect(await saved).toMatchObject({ lead: { values: { 1: 'Ada' } }, isDateDeleted: false });
  live.resolve(makeLive({ leads: [makeLead(0)], leadCount: 501 }));
  await refreshed;
  expect(store.getState().drafts.size).toBe(0);
  expect(findLeadAt(store.getState(), 0)?.values['1']).toBe('Ada');
  expect(store.getState().head.leadCount).toBe(501);
});

test('sends edits of two cells at once, and a slow answer never undoes the later one', async () => {
  const first = hold<Awaited<ReturnType<ListApi['saveCell']>>>();
  const second = { lead: makeLead(0, { values: { 3: 'ada@b.co' } }), isDateDeleted: false };
  const saveCell = vi.fn<ListApi['saveCell']>(({ columnId }) =>
    columnId === nameColumn ? first.promise : Promise.resolve({ value: second }),
  );
  const { store } = openStore({ saveCell });
  const leadId = idOf(1, 1);
  const slow = store.saveCell({ leadId, columnId: nameColumn, value: 'Ada' });
  const quick = store.saveCell({ leadId, columnId: emailColumn, value: 'ada@b.co' });
  expect(saveCell).toHaveBeenCalledTimes(2);
  await quick;
  first.resolve({
    value: { lead: makeLead(0, { values: { 1: 'Ada' } }), isDateDeleted: false },
  });

  expect(await slow).toMatchObject({ lead: { values: { 1: 'Ada', 3: 'ada@b.co' } } });
  expect(findLeadAt(store.getState(), 0)?.values).toEqual({ 1: 'Ada', 3: 'ada@b.co' });
  expect(store.getState().drafts.size).toBe(0);
});

test('keeps the order of several edits of one cell, also after one failed', async () => {
  const first = hold<Awaited<ReturnType<ListApi['saveCell']>>>();
  const saveCell = vi.fn<ListApi['saveCell']>(({ value }) =>
    value === 'A'
      ? first.promise
      : Promise.resolve({
          value: { lead: makeLead(0, { values: { 1: value } }), isDateDeleted: false },
        }),
  );
  const { store } = openStore({ saveCell });
  const save = (value: string) =>
    store.saveCell({ leadId: idOf(1, 1), columnId: nameColumn, value });
  const saves = [save('A'), save('Ad'), save('Ada')];
  await vi.advanceTimersByTimeAsync(0);
  expect(saveCell).toHaveBeenCalledTimes(1);
  first.resolve({ error: 'down' });
  await Promise.all(saves);

  expect(saveCell.mock.calls.map(([{ value }]) => value)).toEqual(['A', 'Ad', 'Ada']);
  expect(findLeadAt(store.getState(), 0)?.values).toEqual({ 1: 'Ada' });
  expect(store.getState().drafts.size).toBe(0);
});

test('keeps a value that was not saved, with the reason, until it is saved or dropped', async () => {
  let isDown = true;
  const lead: Lead = makeLead(0, { values: { 3: 'ada@example.com' } });
  const { store } = openStore({
    saveCell: () =>
      Promise.resolve(isDown ? { error: 'down' } : { value: { lead, isDateDeleted: false } }),
  });
  const edit = { leadId: idOf(1, 1), columnId: emailColumn, value: 'ada@example.com' };
  const key = draftKey(edit.leadId, edit.columnId);
  expect(await store.saveCell(edit)).toEqual({ problem: saveFailure });
  expect(store.getState().drafts.get(key)).toEqual({ value: edit.value, problem: saveFailure });

  isDown = false;
  expect(await store.saveCell(edit)).toEqual({ lead, isDateDeleted: false });
  expect(store.getState().drafts.size).toBe(0);
  isDown = true;
  await store.saveCell(edit);
  store.dropDraft(edit.leadId, edit.columnId);
  expect(store.getState().drafts.size).toBe(0);
});

test('shows why a day was refused, in the words of the server', async () => {
  const error = 'Enter a day that is not in the future, like 2026-04-03.';
  const { store } = openStore({
    saveCell: () => Promise.resolve({ error, code: 'not_a_date' }),
  });
  const edit = { leadId: idOf(1, 1), columnId: nameColumn, value: '03/04/2026' };

  expect(await store.saveCell(edit)).toEqual({ problem: error });

  const key = draftKey(edit.leadId, edit.columnId);
  expect(store.getState().drafts.get(key)).toEqual({ value: edit.value, problem: error });
});

test('lists the leads between two places, also those not loaded', async () => {
  const { store } = openStore();
  const ids = await store.listLeadIds({ first: 198, last: 401 });

  expect(ids).toEqual(Array.from({ length: 204 }, (_, index) => idOf(1, 199 + index)));
});

test('reads chosen leads again a part at a time, and names those that are gone', async () => {
  const { api, store } = openStore({
    loadLive: vi.fn((ids: readonly string[]) =>
      Promise.resolve(ids.length === 1 ? undefined : makeLive({ leads: [makeLead(300)] })),
    ),
  });
  const ids = Array.from({ length: 81 }, (_, index) => idOf(1, index + 300));

  expect(await store.readLeads(ids)).toEqual({
    leads: [makeLead(300)],
    goneIds: ids.slice(0, 80).filter((id) => id !== makeLead(300).id),
  });
  expect(vi.mocked(api.loadLive).mock.calls.map(([asked]) => asked.length)).toEqual([80, 1]);
});

test('a reload of the page data replaces the list and keeps unsaved edits', async () => {
  const { store } = openStore({ saveCell: () => Promise.resolve({ error: 'down' }) });
  await store.saveCell({ leadId: idOf(1, 1), columnId: nameColumn, value: 'Ada' });
  store.load(makeList({ head: makeHead({ name: 'Renamed' }) }));

  expect(store.getState().head.name).toBe('Renamed');
  expect(store.getState().drafts.size).toBe(1);
});
