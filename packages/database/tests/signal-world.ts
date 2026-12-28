import { randomUUID } from 'node:crypto';
import type { CollectedEvent, SignalSettings, WorkflowStep } from '@swift-wing/shared';
import { and, asc, eq } from 'drizzle-orm';
import type { Database } from '../src/create-database.ts';
import { recordVisitHits, storeVisit } from '../src/index.ts';
import { events, signalHits, trackedSignals } from '../src/schema/index.ts';
import {
  createAutomation,
  define,
  deliverEvents,
  listEnrollments,
  make,
} from './automation-fixture.ts';
import { createLeadList, createWorkspace, listRowsByField } from './lead-list.ts';
import type { TestLead } from './lead-list.ts';
import { createSignal, createSite } from './signal-fixture.ts';

type SignalValues = typeof trackedSignals.$inferInsert;
type SignalChange = Partial<Omit<SignalValues, 'kind' | 'settings'>>;

const secondMs = 1000;
const minuteMs = 60 * secondMs;
const hourMs = 60 * minuteMs;
export const dayMs = 24 * hourMs;
export const start = new Date('2026-12-28T10:00:00.000Z');
export const after = (ms: number) => new Date(start.getTime() + ms);
export const inMinutes = (minutes: number) => after(minutes * minuteMs);

export function sendForm(email: string, path = '/contact'): CollectedEvent {
  return { id: randomUUID(), kind: 'form', path, email, name: 'Sara Ali', company: 'Noor Store' };
}

export function viewPage(path: string, at: Date, referrer = ''): CollectedEvent {
  return {
    ...{ id: randomUUID(), kind: 'page', path, title: 'Pricing | Acme', referrer },
    at: at.toISOString(),
  };
}

export async function openSignalWorld(database: Database, leads: readonly TestLead[] = []) {
  const workspaceId = await createWorkspace(database);
  const siteId = await createSite(database, workspaceId);
  const { sheetId, rowIds } = await createLeadList(database, {
    workspaceId,
    fields: ['name', 'company', 'work_email'],
    leads,
  });

  async function track(
    settings: SignalSettings,
    change: SignalChange = {},
    steps: WorkflowStep[] = [make.wait()],
  ) {
    const signalId = await createSignal(database, {
      ...{ workspaceId, sheetId, name: 'Pricing', createdBy: 'user_1' },
      ...{ settings, kind: settings.kind, enabledSince: after(-hourMs) },
      siteId: 'siteId' in settings ? settings.siteId : null,
      ...change,
    });
    const { workflowId } = await createAutomation(database, {
      workspaceId,
      definition: define({ type: 'signal_happens', sheetId: null, signalId }, steps),
    });
    return { signalId, workflowId };
  }

  return {
    ...{ workspaceId, siteId, sheetId, rowIds, track },
    trackPages: (change: SignalChange = {}, times = 3) =>
      track(
        { kind: 'page_viewed', siteId, pathContains: '/pricing', times, withinDays: 7 },
        change,
      ),
    trackForms: (change: SignalChange = {}, steps?: WorkflowStep[]) =>
      track({ kind: 'form_sent', siteId, pathContains: '' }, change, steps),
    visit: (visitorId: string, sent: CollectedEvent[], at = start) =>
      storeVisit(database, { workspaceId, siteId, visitorId, events: sent, at }),
    async viewPricing(visitorId: string, times: number, from = start) {
      for (let index = 0; index < times; index += 1) {
        const at = new Date(from.getTime() + index * minuteMs);
        await storeVisit(database, {
          ...{ workspaceId, siteId, visitorId, at },
          events: [viewPage('/pricing', at)],
        });
      }
    },
    recordAt: (at: Date, limit = 20) => recordVisitHits(database, { at, limit }),
    listHits: (signalId: string) =>
      database
        .select()
        .from(signalHits)
        .where(eq(signalHits.signalId, signalId))
        .orderBy(asc(signalHits.happenedAt), asc(signalHits.id)),
    listEvents: () =>
      database
        .select()
        .from(events)
        .where(and(eq(events.workspaceId, workspaceId), eq(events.kind, 'signal_happened'))),
    listLeads: () => listRowsByField(database, sheetId),
    async countStarted(workflowId: string) {
      await deliverEvents(database);
      return (await listEnrollments(database, workflowId)).length;
    },
  };
}
