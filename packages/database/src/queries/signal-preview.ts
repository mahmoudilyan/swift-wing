import { dayMs, isOwnDomain, mostPreviewCompanies, signalPreviewDays } from '@swift-wing/shared';
import type {
  LookupOutput,
  PreviewSignal,
  SignalHoldReason,
  SignalPreview,
} from '@swift-wing/shared';
import { and, eq, gte, isNull, sql } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { sheets, siteChecks, siteEvents, sites, technologyChanges } from '../schema/index.ts';
import { listPrices } from './automation-context.ts';
import { findDoNotContact } from './do-not-contact.ts';
import { listNamedEvents } from './finished-visits.ts';
import { countWentIn, findShutOut, replaySignal } from './replay-signal.ts';
import type { NamedCompany, ReplayedCompany, SignalPast, ToolChange } from './replay-signal.ts';
import { listLeftOutDomains } from './signal-hits.ts';
import { listSignalKeys } from './signal-leads.ts';
import type { SignalPerson } from './signal-leads.ts';
import { selectListedDomains } from './technology-checks.ts';

type Reader = Pick<Database, '$count' | 'select' | 'selectDistinct'>;
type Request = { workspaceId: string; at: Date; signal: PreviewSignal };
type Seen = SignalPreview['seen'];
type Found = { companies: NamedCompany[]; changes: ToolChange[]; seen: Seen };

export type PreviewedSignal =
  { status: 'previewed'; preview: SignalPreview } | { status: 'site_missing' | 'list_missing' };

const mostEvents = 50_000;

async function ownsSite(database: Reader, workspaceId: string, siteId: string) {
  const isOwn = and(
    eq(sites.id, siteId),
    eq(sites.workspaceId, workspaceId),
    isNull(sites.deletedAt),
  );
  return (await database.$count(sites, isOwn)) > 0;
}

async function ownsList(database: Reader, workspaceId: string, sheetId: string) {
  const isOwn = and(
    eq(sheets.id, sheetId),
    eq(sheets.workspaceId, workspaceId),
    isNull(sheets.deletedAt),
  );
  return (await database.$count(sheets, isOwn)) > 0;
}

async function listVisits(database: Reader, siteId: string, since: Date): Promise<Found> {
  const [events, visits] = await Promise.all([
    listNamedEvents(database, { siteId, since, limit: mostEvents }),
    database.$count(
      siteEvents,
      and(eq(siteEvents.siteId, siteId), gte(siteEvents.occurredAt, since), siteEvents.startsVisit),
    ),
  ]);
  const companies = [...Map.groupBy(events, ({ companyDomain }) => companyDomain)].map(
    ([domain, own]) => ({
      domain,
      name: own.findLast(({ companyName }) => companyName)?.companyName ?? '',
      events: own,
    }),
  );
  return { companies, changes: [], seen: { visits, companies: companies.length, checked: 0 } };
}

async function listChanges(database: Reader, sheetId: string, since: Date): Promise<Found> {
  const listed = sql`${selectListedDomains(eq(sheets.id, sheetId))} as listed`;
  const [changes, [checked]] = await Promise.all([
    database
      .select({
        domain: technologyChanges.domain,
        technology: technologyChanges.technology,
        change: technologyChanges.change,
        happenedAt: technologyChanges.detectedAt,
      })
      .from(technologyChanges)
      .innerJoin(listed, sql`listed.domain = ${technologyChanges.domain}`)
      .where(and(gte(technologyChanges.detectedAt, since), isNull(technologyChanges.refusedAt)))
      .orderBy(technologyChanges.detectedAt, technologyChanges.id)
      .limit(mostEvents),
    database
      .select({ total: sql`count(*)`.mapWith(Number) })
      .from(siteChecks)
      .innerJoin(listed, sql`listed.domain = ${siteChecks.domain}`)
      .where(sql`${siteChecks.firstSucceededAt} < ${siteChecks.succeededAt}`),
  ]);
  const seen = { visits: 0, companies: 0, checked: checked?.total ?? 0 };
  return { companies: [], changes, seen };
}

const nothingFound: Found = {
  companies: [],
  changes: [],
  seen: { visits: 0, companies: 0, checked: 0 },
};

async function findPast(database: Reader, { at, signal, workspaceId }: Request) {
  const { settings } = signal;
  const since = new Date(at.getTime() - signalPreviewDays * dayMs);
  if ('siteId' in settings) {
    return (await ownsSite(database, workspaceId, settings.siteId))
      ? listVisits(database, settings.siteId, since)
      : 'site_missing';
  }
  const sheetId = 'sheetId' in settings ? settings.sheetId : signal.sheetId;
  if (!(await ownsList(database, workspaceId, sheetId))) {
    return 'list_missing';
  }
  return settings.kind === 'technology_changed'
    ? listChanges(database, sheetId, since)
    : nothingFound;
}

function listPeople({ events }: NamedCompany): SignalPerson[] {
  const people = events.flatMap(({ email, personName }) =>
    email === null ? [] : [[email, { email, name: personName }] as const],
  );
  return [...new Map(people).values()];
}

function listDomains({ changes, companies }: Found) {
  return [...new Set([...companies, ...changes].map(({ domain }) => domain))];
}

async function readPast(
  database: Reader,
  { signal, workspaceId }: Request,
  found: Found,
): Promise<SignalPast> {
  const domains = listDomains(found);
  const keys = [
    ...domains.flatMap((domain) => listSignalKeys({ company: { domain, name: '' }, person: null })),
    ...found.companies.flatMap((company) =>
      listPeople(company).flatMap((person) => listSignalKeys({ company, person })),
    ),
  ];
  const own = await database
    .select({ domain: sites.domain })
    .from(sites)
    .where(and(eq(sites.workspaceId, workspaceId), isNull(sites.deletedAt)));
  const ownDomains = own.map(({ domain }) => domain);
  const [doNotContact, leftOut] = await Promise.all([
    findDoNotContact(database, { workspaceId, keys }),
    listLeftOutDomains(database, { workspaceId, sheetIds: signal.leaveOutSheetIds, domains }),
  ]);
  return {
    companies: found.companies,
    changes: found.changes,
    leftOut,
    isOwnCompany: (domain) => isOwnDomain(domain, ownDomains),
    isDoNotContact: (lead) => doNotContact.find(listSignalKeys(lead)) !== undefined,
  };
}

function describeCompany({ domain, heldBack, wentIn }: ReplayedCompany) {
  const shown = wentIn.at(-1) ?? heldBack.at(-1);
  return shown === undefined
    ? []
    : [
        {
          ...{ domain, facts: shown.facts, heldFor: shown.hold },
          name: shown.lead.company.name,
          happenedAt: shown.happenedAt.toISOString(),
        },
      ];
}

function countReasons(companies: readonly ReplayedCompany[]) {
  const counts: Partial<Record<SignalHoldReason, number>> = {};
  for (const { heldBack, wentIn } of companies) {
    const reason = heldBack.at(-1)?.hold ?? null;
    if (wentIn.length === 0 && reason !== null) {
      counts[reason] = (counts[reason] ?? 0) + 1;
    }
  }
  return counts;
}

const lookedUp = { find_email: 'work_email', find_phone: 'phone_number' } as const;

async function estimateCost(
  database: Reader,
  { signal, workspaceId }: Request,
  companies: readonly ReplayedCompany[],
): Promise<SignalPreview['cost']> {
  const outputs = signal.actions.flatMap(({ type }): LookupOutput[] =>
    type === 'find_email' || type === 'find_phone' ? [lookedUp[type]] : [],
  );
  if (outputs.length === 0) {
    return { lines: [], totalMicros: 0 };
  }
  const prices = await listPrices(database, workspaceId);
  const wentIn = companies.filter((company) => company.wentIn.length > 0);
  const withoutEmail = wentIn.filter((company) =>
    company.wentIn.some(({ lead }) => (lead.person?.email ?? null) === null),
  );
  const lines = outputs.map((output) => {
    const { exact: isExact = false, priceMicros = 0 } = prices[output] ?? {};
    const { length: count } = output === 'work_email' ? withoutEmail : wentIn;
    return { output, count, isExact, micros: count * priceMicros };
  });
  return { lines, totalMicros: lines.reduce((total, { micros }) => total + micros, 0) };
}

export async function previewSignal(database: Reader, request: Request): Promise<PreviewedSignal> {
  const found = await findPast(database, request);
  if (typeof found === 'string') {
    return { status: found };
  }
  const { signal } = request;
  const past = await readPast(database, request, found);
  const companies = replaySignal(past, signal);
  const companyCount = countWentIn(companies);
  return {
    status: 'previewed',
    preview: {
      days: signalPreviewDays,
      companyCount,
      leftOutCount: companies.length - companyCount,
      leftOut: countReasons(companies),
      companies: companies
        .flatMap(describeCompany)
        .toSorted(
          (left, right) =>
            Number(left.heldFor !== null) - Number(right.heldFor !== null) ||
            right.happenedAt.localeCompare(left.happenedAt),
        )
        .slice(0, mostPreviewCompanies),
      seen: found.seen,
      shutOut: companyCount === 0 ? findShutOut(past, signal) : null,
      cost: await estimateCost(database, request, companies),
    },
  };
}
