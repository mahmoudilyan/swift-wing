import {
  companyKeys,
  countries,
  leadKeys,
  maximumListLeads,
  notConfirmed,
} from '@swift-wing/shared';
import type { CheckedCompany, CompanyTextColumn, LeadField } from '@swift-wing/shared';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { leads, listBuilds } from '../schema/index.ts';
import { appendRows, countRows } from './append-rows.ts';
import { closeBuild } from './build-status.ts';
import { findDoNotContact } from './do-not-contact.ts';
import { recordEvents } from './events.ts';
import { indexRows, lockWorkspaceLeads } from './leads.ts';
import { chargeLeads, lockBuild } from './list-builds.ts';
import type { Build, BuildStatus } from './list-builds.ts';
import { findTextColumn, listColumns } from './list-columns.ts';
import type { ListColumn } from './list-columns.ts';
import { refreshSheetStats } from './list-stats.ts';

const pageSize = 100;
const readForEachAsked = 5;
const alwaysReadPages = 10;
const countryNames = new Map(countries.map(({ code, name }) => [code, name]));

type LeaveOutRequest = Pick<
  Build,
  'leaveOutDoNotContact' | 'leaveOutKnown' | 'sheetId' | 'workspaceId'
>;
type Candidate = Pick<CheckedCompany, 'domain'> & Partial<Pick<CheckedCompany, 'email'>>;

export type LeftOutCounts = {
  checkedCount: number;
  goneCount: number;
  outsideCount: number;
  knownCount: number;
  unfitCount: number;
};

export type CompanyPageResult = {
  buildId: string;
  branch: number;
  page: number;
  branchCount: number;
  companies: readonly CheckedCompany[];
  counts: LeftOutCounts;
  cursor: string | null;
  costMicros: number;
  isLast: boolean;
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
  return new Set(found.map(({ domain }) => domain));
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
    const read = field === null ? readers.get(id) : fieldReaders[field];
    return read?.(company) ?? '';
  };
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
  const rowIds = await appendRows(transaction, sheetId, { columns, rows, hasFoundContacts: true });
  await indexRows(transaction, { workspaceId, rowIds });
  await recordEvents(transaction, [{ kind: 'lead_joined_list', workspaceId, sheetId, rowIds }]);
  await refreshSheetStats(transaction, { sheetId });
}

export function countReadablePages(requestedCount: number) {
  return alwaysReadPages + Math.ceil((requestedCount * readForEachAsked) / pageSize);
}

async function chooseCompanies(
  transaction: Transaction,
  build: Build,
  companies: readonly CheckedCompany[],
) {
  const { requestedCount, addedCount, sheetId } = build;
  const candidates = await leaveOutCompanies(transaction, build, companies);
  const listRoom = maximumListLeads - (await countRows(transaction, sheetId));
  const room = Math.max(0, Math.min(requestedCount - addedCount, listRoom));
  return {
    chosen: candidates.slice(0, room),
    knownCount: companies.length - candidates.length,
    isFull: candidates.length >= room,
  };
}

async function savePage(
  transaction: Transaction,
  build: Build,
  { companies, counts, cursor, costMicros, isLast, branchCount }: CompanyPageResult,
): Promise<BuildStatus> {
  if (build.isListDeleted) {
    await closeBuild(transaction, build, 'cancelled');
    return 'cancelled';
  }
  await lockWorkspaceLeads(transaction, build.workspaceId);
  const { chosen, isFull, knownCount } = await chooseCompanies(transaction, build, companies);
  await addRows(transaction, build, chosen);
  const plus = (column: (typeof listBuilds)[keyof LeftOutCounts], added: number) =>
    sql`${column} + ${added}`;
  const next = await chargeLeads(transaction, build, {
    total: chosen.length,
    isLast,
    cursor: isLast ? null : cursor,
    costMicros: sql`${listBuilds.costMicros} + ${costMicros}`,
    checkedCount: plus(listBuilds.checkedCount, counts.checkedCount),
    goneCount: plus(listBuilds.goneCount, counts.goneCount),
    outsideCount: plus(listBuilds.outsideCount, counts.outsideCount),
    knownCount: plus(listBuilds.knownCount, counts.knownCount + knownCount),
    unfitCount: plus(listBuilds.unfitCount, counts.unfitCount),
    unconfirmedCount: sql`${listBuilds.unconfirmedCount} + ${
      chosen.filter(({ checkedOn }) => checkedOn === null).length
    }`,
  });
  const mostPages = countReadablePages(build.requestedCount);
  if (!isFull && next.branch < branchCount && next.pagesRead < mostPages) {
    return 'running';
  }
  await closeBuild(transaction, next, 'finished');
  return 'finished';
}

export function saveCompanyPage(
  database: Database,
  found: CompanyPageResult,
): Promise<BuildStatus | undefined> {
  return database.transaction(async (transaction): Promise<BuildStatus | undefined> => {
    const build = await lockBuild(transaction, found.buildId);
    const isExpected =
      build?.status === 'running' && build.branch === found.branch && build.page === found.page;
    return isExpected ? savePage(transaction, build, found) : build?.status;
  });
}
