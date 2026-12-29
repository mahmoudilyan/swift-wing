import { randomUUID } from 'node:crypto';
import type { Database } from '../src/create-database.ts';
import {
  siteEvents,
  sites,
  siteVisitors,
  signalHits,
  trackedSignals,
} from '../src/schema/index.ts';
import { takeFirst } from './take-first.ts';

type SignalValues = typeof trackedSignals.$inferInsert;
type HitValues = typeof signalHits.$inferInsert;

export function createSiteKey() {
  return `sw_${randomUUID().replaceAll('-', '').slice(0, 24)}`;
}

export function newSite(workspaceId: string): typeof sites.$inferInsert {
  return { workspaceId, domain: 'acme.example', publicKey: createSiteKey(), createdBy: 'user_1' };
}

export async function createSite(database: Database, workspaceId: string) {
  return takeFirst(
    await database.insert(sites).values(newSite(workspaceId)).returning({ id: sites.id }),
  ).id;
}

export async function createVisitor(
  database: Database,
  { workspaceId, siteId }: { workspaceId: string; siteId: string },
) {
  const visitorId = randomUUID();
  await database.insert(siteVisitors).values({ workspaceId, siteId, visitorId });
  return visitorId;
}

export function newPageView(visitor: {
  workspaceId: string;
  siteId: string;
  visitorId: string;
}): typeof siteEvents.$inferInsert {
  return {
    ...visitor,
    id: randomUUID(),
    kind: 'page',
    path: '/pricing',
    pageKey: '/pricing',
    occurredAt: new Date(),
  };
}

export function newPageSignal({
  workspaceId,
  siteId,
  sheetId,
}: {
  workspaceId: string;
  siteId: string;
  sheetId: string;
}): SignalValues {
  return {
    workspaceId,
    siteId,
    sheetId,
    name: 'Pricing visits',
    kind: 'page_viewed',
    settings: { kind: 'page_viewed', siteId, pathContains: '/pricing', times: 2, withinDays: 7 },
    createdBy: 'user_1',
  };
}

export async function createSignal(database: Database, values: SignalValues) {
  return takeFirst(
    await database.insert(trackedSignals).values(values).returning({ id: trackedSignals.id }),
  ).id;
}

export function newHit(place: { workspaceId: string; signalId: string }): HitValues {
  return {
    ...place,
    dedupeKey: 'noor.example 2026-12-28',
    happenedAt: new Date(),
    companyName: 'Noor Store',
    companyDomain: 'noor.example',
    facts: { kind: 'page_viewed', path: '/pricing', title: '', times: 2, withinDays: 7 },
    source: 'script',
  };
}
