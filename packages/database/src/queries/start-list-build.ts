import {
  companyTextColumns,
  findCompanyPrice,
  maximumListLeads,
  personPriceMicros,
  toolCompanyPriceMicros,
} from '@swift-wing/shared';
import type { CompanyQuery, LeadField, ListSource, RuleGroup } from '@swift-wing/shared';
import { and, eq } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { listBuilds, sheets } from '../schema/index.ts';
import { createSources } from './company-pages.ts';
import { findCredits, reserveSearchCredits } from './credits.ts';
import type { LeaveOut } from './known-people.ts';
import { ensureFieldColumns, ensureTextColumns } from './list-columns.ts';
import { countRows } from './append-rows.ts';
import { refreshSheetStats } from './list-stats.ts';
import { lockList, lockRequest } from './lock-list.ts';
import { usageMonth } from './usage.ts';

const peopleFields = [
  'name',
  'job_title',
  'company',
  'company_domain',
  'country',
  'industry',
  'company_size',
  'linkedin_url',
] as const satisfies readonly LeadField[];
const companyFields = [
  'company',
  'company_domain',
  'country',
  'work_email',
  'phone',
] as const satisfies readonly LeadField[];

type Order = LeaveOut & {
  workspaceId: string;
  requestId: string;
  destination: { name: string } | { listId: string };
  at: Date;
};
export type PeopleBuild = Order & {
  rules: RuleGroup;
  peopleCount: number;
  companyLimit?: number | null;
};
export type CompanyBuild = Order & { query: CompanyQuery; companyCount: number };
export type NewListBuild = PeopleBuild | CompanyBuild;

type Plan = {
  source: ListSource;
  rules: RuleGroup | null;
  fields: readonly LeadField[];
  texts: readonly string[];
  values: Pick<
    typeof listBuilds.$inferInsert,
    | 'companyLimit'
    | 'companyPriceMicros'
    | 'kind'
    | 'priceMicros'
    | 'query'
    | 'requestedCount'
    | 'rules'
    | 'sources'
  >;
};

function planBuild(request: NewListBuild): Plan {
  if ('query' in request) {
    const { query, companyCount: requestedCount } = request;
    return {
      source: 'technology',
      rules: null,
      fields: companyFields,
      texts: companyTextColumns,
      values: {
        ...{ kind: 'companies', query, requestedCount, priceMicros: findCompanyPrice(query) },
        sources: createSources(query, requestedCount),
      },
    };
  }
  const { rules, companyLimit = null, peopleCount: requestedCount } = request;
  return {
    source: 'people_search',
    rules,
    fields: peopleFields,
    texts: [],
    values: {
      ...{ kind: 'people', rules, requestedCount, priceMicros: personPriceMicros },
      companyLimit,
      companyPriceMicros: companyLimit === null ? 0 : toolCompanyPriceMicros,
    },
  };
}

function priceBuild({ values }: Plan) {
  const { companyLimit, companyPriceMicros, priceMicros, requestedCount } = values;
  return requestedCount * priceMicros + (companyLimit ?? 0) * (companyPriceMicros ?? 0);
}

export type StartBuildResult =
  | { status: 'started'; buildId: string; listId: string }
  | { status: 'not_enough_credits'; leftMicros: number }
  | {
      status: 'already_adding' | 'live_list' | 'list_full' | 'not_found' | 'other_workspace';
    };

async function findRequest(
  transaction: Transaction,
  { workspaceId, requestId }: NewListBuild,
): Promise<StartBuildResult | undefined> {
  await lockRequest(transaction, requestId);
  const [found] = await transaction
    .select({ buildId: listBuilds.id, listId: sheets.id, workspaceId: sheets.workspaceId })
    .from(listBuilds)
    .innerJoin(sheets, eq(sheets.id, listBuilds.sheetId))
    .where(eq(listBuilds.requestId, requestId));
  if (found === undefined) {
    return undefined;
  }
  const { buildId, listId } = found;
  return found.workspaceId === workspaceId
    ? { status: 'started', buildId, listId }
    : { status: 'other_workspace' };
}

async function findProblem(
  transaction: Transaction,
  { workspaceId, destination }: NewListBuild,
): Promise<StartBuildResult | undefined> {
  if ('name' in destination) {
    return undefined;
  }
  const { listId: sheetId } = destination;
  const list = await lockList(transaction, { workspaceId, sheetId });
  if (list === undefined) {
    return { status: 'not_found' };
  }
  if (list.isLive) {
    return { status: 'live_list' };
  }
  const running = await transaction.$count(
    listBuilds,
    and(eq(listBuilds.sheetId, sheetId), eq(listBuilds.status, 'running')),
  );
  if (running > 0) {
    return { status: 'already_adding' };
  }
  return (await countRows(transaction, sheetId)) >= maximumListLeads
    ? { status: 'list_full' }
    : undefined;
}

async function readLeftMicros(
  transaction: Transaction,
  request: { workspaceId: string; month: string },
) {
  const credits = await findCredits(transaction, request);
  const { allowanceMicros, spentMicros, reservedMicros } = credits ?? {
    allowanceMicros: 0,
    spentMicros: 0,
    reservedMicros: 0,
  };
  return Math.max(0, (allowanceMicros ?? 0) - spentMicros - reservedMicros);
}

async function openList(
  transaction: Transaction,
  { workspaceId, destination }: NewListBuild,
  { source, rules }: Plan,
) {
  if ('listId' in destination) {
    return destination.listId;
  }
  const [created] = await transaction
    .insert(sheets)
    .values({ workspaceId, name: destination.name, source, rules })
    .returning({ id: sheets.id });
  if (created === undefined) {
    throw new Error('The list was not created');
  }
  return created.id;
}

export function startListBuild(
  database: Database,
  request: NewListBuild,
): Promise<StartBuildResult> {
  return database.transaction(async (transaction): Promise<StartBuildResult> => {
    const answer =
      (await findRequest(transaction, request)) ?? (await findProblem(transaction, request));
    if (answer !== undefined) {
      return answer;
    }
    const { workspaceId, requestId, leaveOutKnown, leaveOutDoNotContact } = request;
    const plan = planBuild(request);
    const month = usageMonth(request.at);
    const micros = priceBuild(plan);
    if (!(await reserveSearchCredits(transaction, { workspaceId, month, micros }))) {
      const leftMicros = await readLeftMicros(transaction, { workspaceId, month });
      return { status: 'not_enough_credits', leftMicros };
    }
    const listId = await openList(transaction, request, plan);
    await ensureFieldColumns(transaction, listId, plan.fields);
    await ensureTextColumns(transaction, listId, plan.texts);
    await refreshSheetStats(transaction, { sheetId: listId });
    const [build] = await transaction
      .insert(listBuilds)
      .values({
        ...plan.values,
        requestId,
        sheetId: listId,
        leaveOutKnown,
        leaveOutDoNotContact,
        usageMonth: month,
        reservedMicros: micros,
      })
      .returning({ id: listBuilds.id });
    if (build === undefined) {
      throw new Error('The build was not created');
    }
    return { status: 'started', buildId: build.id, listId };
  });
}
