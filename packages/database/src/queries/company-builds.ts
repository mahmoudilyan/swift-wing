import { listCompanyBranches } from '@swift-wing/enrichment';
import type { SourceCompany } from '@swift-wing/enrichment';
import {
  companyKeys,
  countries,
  isOwnField,
  leadKeys,
  maximumListLeads,
  notConfirmed,
  unknownOrigin,
} from '@swift-wing/shared';
import type { CheckedCompany, CompanyTextColumn, LeadField, StoreOrigin } from '@swift-wing/shared';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { leads, listBuilds } from '../schema/index.ts';
import type { PendingCompany } from '../schema/list-build.ts';
import { appendRows, countRows } from './append-rows.ts';
import { closeBuild } from './build-status.ts';
import { hasMorePages } from './company-pages.ts';
import { findDoNotContact } from './do-not-contact.ts';
import { recordEvents } from './events.ts';
import { markFoundContacts } from './found-contacts.ts';
import type { FoundContact } from './found-contacts.ts';
import { indexRows, lockWorkspaceLeads } from './leads.ts';
import { chargeLeads, lockBuild } from './list-builds.ts';
import type { Build, BuildStatus } from './list-builds.ts';
import { findTextColumn, listColumns } from './list-columns.ts';
import type { ListColumn } from './list-columns.ts';
import { refreshSheetStats } from './list-stats.ts';
import { listUnindexedCompanies } from './unindexed-companies.ts';

const whatsappOrigin: StoreOrigin = 'store_website';
const longestRefusalMs = 24 * 60 * 60 * 1000;
const countryNames = new Map(countries.map(({ code, name }) => [code, name]));

type LeaveOutRequest = Pick<
  Build,
  'leaveOutDoNotContact' | 'leaveOutKnown' | 'sheetId' | 'workspaceId'
>;
type Candidate = Pick<CheckedCompany, 'domain'> & Partial<Pick<CheckedCompany, 'email'>>;

export type FoundCompanies = {
  buildId: string;
  branch: number;
  page: number;
  companies: readonly SourceCompany[];
  outsideCount: number;
  knownCount: number;
  cursor: string | null;
  costMicros: number;
  isLast: boolean;
};

const leftOutColumns = {
  gone: listBuilds.goneCount,
  outside: listBuilds.outsideCount,
  unfit: listBuilds.unfitCount,
  changed: listBuilds.changedCount,
  unchecked: listBuilds.uncheckedCount,
} as const;
type LeftOutKind = keyof typeof leftOutColumns;
export type CompanyResult = { domain: string; network: string | null } & (
  { kind: LeftOutKind } | { kind: 'usable'; company: CheckedCompany }
);
export type CheckedCompanies = {
  buildId: string;
  at: Date;
  results: readonly CompanyResult[];
  left: readonly { domain: string; network: string | null; refusals: number }[];
  waiting: { network: string; until: Date } | null;
};

function readKey({ domain }: Candidate) {
  return companyKeys({ company_domain: domain })[0]?.key;
}

async function listKnownDomains(
  database: Pick<Database, 'select' | 'selectDistinct'>,
  { workspaceId, sheetId, leaveOutKnown }: LeaveOutRequest,
  domains: readonly string[],
) {
  const isInList = and(eq(leads.sheetId, sheetId), isNull(leads.name));
  const found = await database
    .selectDistinct({ domain: leads.companyDomain })
    .from(leads)
    .where(
      and(
        eq(leads.workspaceId, workspaceId),
        sql`${leads.companyDomain} = any(${sql.param([...domains])}::text[])`,
        leaveOutKnown ? undefined : isInList,
      ),
    );
  const changed = await listUnindexedCompanies(database, {
    workspaceId,
    sheetId: leaveOutKnown ? undefined : sheetId,
  });
  return new Set([
    ...found.map(({ domain }) => domain),
    ...changed.filter(({ hasPerson }) => leaveOutKnown || !hasPerson).map(({ domain }) => domain),
  ]);
}

export async function leaveOutCompanies<Company extends Candidate>(
  database: Pick<Database, 'select' | 'selectDistinct'>,
  request: LeaveOutRequest,
  companies: readonly Company[],
): Promise<Company[]> {
  const byKey = new Map<string, Company>();
  for (const company of companies) {
    const key = readKey(company);
    if (key !== undefined && !byKey.has(key)) {
      byKey.set(key, company);
    }
  }
  const known = await listKnownDomains(database, request, [...byKey.keys()]);
  const candidates = [...byKey]
    .filter(([key]) => !known.has(key))
    .map(([key, company]) => ({
      company,
      keys: [
        ...companyKeys({ company_domain: key }),
        ...leadKeys({ work_email: company.email ?? null }),
      ],
    }));
  if (!request.leaveOutDoNotContact || candidates.length === 0) {
    return candidates.map(({ company }) => company);
  }
  const refused = await findDoNotContact(database, {
    workspaceId: request.workspaceId,
    keys: candidates.flatMap(({ keys }) => keys),
  });
  return candidates
    .filter(({ keys }) => refused.find(keys) === undefined)
    .map(({ company }) => company);
}

const fieldReaders: Partial<Record<LeadField, (company: CheckedCompany) => string | null>> = {
  company: ({ name }) => name,
  company_domain: ({ domain }) => domain,
  country: ({ countryCode }) => countryNames.get(countryCode ?? '') ?? null,
  work_email: ({ email }) => email,
  phone: ({ phone }) => phone,
};
const originReaders: Partial<Record<LeadField, (company: CheckedCompany) => string | null>> = {
  country: ({ origins }) => origins.country ?? unknownOrigin,
  work_email: ({ origins }) => origins.email ?? unknownOrigin,
  phone: ({ origins }) => origins.phone ?? unknownOrigin,
};
const textReaders: Record<CompanyTextColumn, (company: CheckedCompany) => string | null> = {
  Uses: ({ technologies }) => technologies.join(', '),
  Checked: ({ checkedOn }) => checkedOn ?? notConfirmed,
  WhatsApp: ({ whatsapp }) => whatsapp,
  Instagram: ({ instagram }) => instagram,
};

function createCellReader(columns: readonly ListColumn[]) {
  const readers = new Map(
    Object.entries(textReaders).map(([name, read]) => [findTextColumn(columns, name)?.id, read]),
  );
  return (company: CheckedCompany, { id, field }: ListColumn) => {
    const read = field === null || isOwnField(field) ? readers.get(id) : fieldReaders[field];
    return read?.(company) ?? '';
  };
}

function readCellOrigin(company: CheckedCompany, { field }: ListColumn) {
  return field === null || isOwnField(field) ? null : (originReaders[field]?.(company) ?? null);
}

function listContacts({ countryCode: country, email, origins, phone, whatsapp }: CheckedCompany) {
  const contacts: (Omit<FoundContact, 'value'> & { value: string | null })[] = [
    { kind: 'email', value: email, source: origins.email ?? unknownOrigin },
    { kind: 'phone', value: phone, source: origins.phone ?? unknownOrigin },
    { kind: 'phone', value: whatsapp, source: whatsappOrigin },
  ];
  return contacts.flatMap(({ value, ...contact }): FoundContact[] =>
    value === null ? [] : [{ ...contact, value, country }],
  );
}

async function addRows(
  transaction: Transaction,
  { workspaceId, sheetId }: Build,
  companies: readonly CheckedCompany[],
) {
  if (companies.length === 0) {
    return;
  }
  const columns = await listColumns(transaction, sheetId);
  const readCell = createCellReader(columns);
  const rows = companies.map((company) => columns.map((column) => readCell(company, column)));
  const origins = companies.map((company) =>
    columns.map((column) => readCellOrigin(company, column)),
  );
  await markFoundContacts(transaction, workspaceId, companies.flatMap(listContacts));
  const rowIds = await appendRows(transaction, sheetId, {
    ...{ columns, rows, origins },
    hasFoundContacts: true,
  });
  await indexRows(transaction, { workspaceId, rowIds });
  await recordEvents(transaction, [{ kind: 'lead_joined_list', workspaceId, sheetId, rowIds }]);
  await refreshSheetStats(transaction, { sheetId });
}

async function countRoom(transaction: Transaction, build: Build) {
  const listRoom = maximumListLeads - (await countRows(transaction, build.sheetId));
  return Math.max(0, Math.min(build.requestedCount - build.addedCount, listRoom));
}

async function closeWhenDone(
  transaction: Transaction,
  build: Build,
  isFull: boolean,
): Promise<BuildStatus> {
  if (!isFull && (build.pending.length > 0 || hasMorePages(build))) {
    return 'running';
  }
  await closeBuild(transaction, build, 'finished');
  return 'finished';
}

async function withRunningBuild(
  database: Database,
  buildId: string,
  save: (transaction: Transaction, build: Build) => Promise<BuildStatus>,
): Promise<BuildStatus | undefined> {
  return database.transaction(async (transaction) => {
    const build = await lockBuild(transaction, buildId);
    if (build?.status !== 'running') {
      return build?.status;
    }
    if (build.isListDeleted) {
      await closeBuild(transaction, build, 'cancelled');
      return 'cancelled';
    }
    return save(transaction, build);
  });
}

export function saveFoundCompanies(
  database: Database,
  found: FoundCompanies,
): Promise<BuildStatus | undefined> {
  return withRunningBuild(database, found.buildId, async (transaction, build) => {
    const source = build.sources[found.branch];
    if (source?.isDone !== false || source.page !== found.page) {
      return build.status;
    }
    const seen = new Set(build.pending.map(({ company }) => readKey(company)));
    const fresh = found.companies.filter((company) => !seen.has(readKey(company)));
    const branches = build.query === null ? [] : listCompanyBranches(build.query);
    const searched = [...(branches[found.branch]?.technologies ?? [])];
    const pending: PendingCompany[] = [
      ...build.pending,
      ...fresh.map((company) => ({ company, searched, network: null, refusals: 0 })),
    ];
    const knownCount = build.knownCount + found.knownCount;
    const { cursor, isLast } = found;
    const read = { ...source, page: source.page + 1, cursor, isDone: isLast };
    const sources = build.sources.with(found.branch, read);
    const next = { sources, pagesRead: build.pagesRead + 1, pending, knownCount };
    await transaction
      .update(listBuilds)
      .set({
        ...next,
        costMicros: sql`${listBuilds.costMicros} + ${found.costMicros}`,
        outsideCount: sql`${listBuilds.outsideCount} + ${found.outsideCount}`,
      })
      .where(eq(listBuilds.id, build.id));
    return closeWhenDone(transaction, { ...build, ...next }, false);
  });
}

function keepWaiting(
  pending: readonly PendingCompany[],
  settled: ReadonlySet<string>,
  left: CheckedCompanies['left'],
) {
  const changes = new Map(left.map(({ domain, ...change }) => [domain, change]));
  const open = pending
    .filter(({ company }) => !settled.has(company.domain))
    .map((item) => ({ item, next: { ...item, ...changes.get(item.company.domain) } }));
  const wasRefused = ({ item, next }: (typeof open)[number]) => next.refusals > item.refusals;
  return [...open.filter((one) => !wasRefused(one)), ...open.filter(wasRefused)].map(
    ({ next }) => next,
  );
}

function readRefusedSince(build: Build, { at, results, waiting }: CheckedCompanies) {
  if (waiting === null) {
    return null;
  }
  const hasAnswered = results.some(({ network }) => network === waiting.network);
  return hasAnswered ? at : (build.refusedSince ?? at);
}

function countKinds(results: readonly CompanyResult[], uncheckedCount: number) {
  const plus = (kind: LeftOutKind, more = 0) =>
    sql`${leftOutColumns[kind]} + ${results.filter((result) => result.kind === kind).length + more}`;
  return {
    checkedCount: sql`${listBuilds.checkedCount} + ${results.filter(({ kind }) => kind !== 'unchecked').length}`,
    goneCount: plus('gone'),
    outsideCount: plus('outside'),
    unfitCount: plus('unfit'),
    changedCount: plus('changed'),
    uncheckedCount: plus('unchecked', uncheckedCount),
  };
}

export function saveCheckedCompanies(
  database: Database,
  checked: CheckedCompanies,
): Promise<BuildStatus | undefined> {
  return withRunningBuild(database, checked.buildId, async (transaction, build) => {
    const { at, left, waiting } = checked;
    const places = new Map(build.pending.map(({ company }, place) => [company.domain, place]));
    const readPlace = ({ domain }: CompanyResult) => places.get(domain) ?? -1;
    const results = checked.results
      .filter((result) => readPlace(result) !== -1)
      .toSorted((first, second) => readPlace(first) - readPlace(second));
    const usable = results.flatMap((result) => (result.kind === 'usable' ? [result.company] : []));
    await lockWorkspaceLeads(transaction, build.workspaceId);
    const candidates = await leaveOutCompanies(transaction, build, usable);
    const room = await countRoom(transaction, build);
    const chosen = candidates.slice(0, room);
    await addRows(transaction, build, chosen);

    const settled = new Set(results.map(({ domain }) => domain));
    const open = keepWaiting(build.pending, settled, left);
    const refusedSince = readRefusedSince(build, { ...checked, results });
    const isGivenUp =
      refusedSince !== null && at.getTime() - refusedSince.getTime() >= longestRefusalMs;
    const isOver = isGivenUp || candidates.length >= room;
    const pending = isOver ? [] : open;
    const isWaiting = waiting !== null && pending.length > 0;
    const knownCount = build.knownCount + usable.length - candidates.length;
    const charged = await chargeLeads(transaction, build, {
      total: chosen.length,
      ...countKinds(results, isGivenUp ? open.length : 0),
      pending,
      refusedSince: isWaiting ? refusedSince : null,
      waitingFor: isWaiting ? waiting.network : null,
      waitingUntil: isWaiting ? waiting.until : null,
      knownCount,
      unconfirmedCount: sql`${listBuilds.unconfirmedCount} + ${
        chosen.filter(({ checkedOn }) => checkedOn === null).length
      }`,
    });
    return closeWhenDone(transaction, { ...charged, pending, knownCount }, isOver);
  });
}
