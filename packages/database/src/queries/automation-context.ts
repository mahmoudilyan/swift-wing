import { providerCatalog } from '@swift-wing/enrichment';
import {
  adPlatforms,
  lookupOutputs,
  readLeadField,
  readLookupOutput,
  toCredits,
} from '@swift-wing/shared';
import type {
  AccountState,
  AdPlatform,
  LookupOutput,
  Platform,
  WorkflowContext,
  WorkflowOptions,
} from '@swift-wing/shared';
import { and, asc, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import {
  audiences,
  audienceTargets,
  sheetColumns,
  sheetRows,
  sheets,
  waterfallVersions,
  workflows,
  workflowVersions,
} from '../schema/index.ts';
import { byName } from './by-name.ts';
import { findAccounts } from './connections.ts';
import type { Account } from './connections.ts';
import { findCredits } from './credits.ts';
import { readDataSource } from './data-source.ts';
import { liveRowsOf, listLiveColumns, matchView, valueOf } from './lead-filters.ts';
import type { SheetReference } from './lead-filters.ts';
import { findDefaultLimits, mostForOneLead } from './run-estimate.ts';
import { findSheet } from './sheets.ts';
import { mayReadCompanies } from './hubspot-account.ts';
import { listSignalNames, listWorkflowSignals } from './signal-names.ts';
import { usageMonth } from './usage.ts';

type Reader = Pick<Database, 'select' | 'selectDistinct'>;
export type WorkflowSettings = {
  platformsSetUp: readonly Platform[];
  webhooks: WorkflowContext['webhooks'];
};
export type ContextRequest = WorkflowSettings & { workspaceId: string; at: Date };

const leadOptionCount = 20;

async function listListOptions(database: Reader, workspaceId: string) {
  const ownLive = and(eq(sheets.workspaceId, workspaceId), isNull(sheets.deletedAt));
  const [lists, columns] = await Promise.all([
    database
      .select({ id: sheets.id, name: sheets.name, live: sheets.isLive })
      .from(sheets)
      .where(ownLive)
      .orderBy(desc(sheets.createdAt), desc(sheets.id)),
    database
      .selectDistinct({
        sheetId: sheetColumns.sheetId,
        position: sheetColumns.position,
        key: sheetColumns.key,
        id: sheetColumns.id,
        name: sheetColumns.name,
        field: sheetColumns.field,
        output: waterfallVersions.output,
      })
      .from(sheetColumns)
      .innerJoin(sheets, eq(sheets.id, sheetColumns.sheetId))
      .leftJoin(waterfallVersions, eq(waterfallVersions.columnId, sheetColumns.id))
      .where(and(ownLive, isNull(sheetColumns.deletedAt)))
      .orderBy(asc(sheetColumns.sheetId), asc(sheetColumns.position), asc(sheetColumns.key)),
  ]);
  const byList = Map.groupBy(columns, ({ sheetId }) => sheetId);
  return lists.map((list) => ({
    ...list,
    columns: (byList.get(list.id) ?? []).map(({ id, name, field, output }) => ({
      id,
      name,
      field: readLeadField(field),
      output: readLookupOutput(output),
    })),
  }));
}

function isAdPlatform(platform: Platform): platform is AdPlatform {
  return adPlatforms.some((name) => name === platform);
}

async function listAudienceOptions(
  database: Reader,
  workspaceId: string,
  accounts: Record<Platform, Account>,
) {
  const rows = await database
    .select({ id: audiences.id, name: audiences.name, platform: audienceTargets.platform })
    .from(audiences)
    .leftJoin(
      audienceTargets,
      and(eq(audienceTargets.audienceId, audiences.id), isNull(audienceTargets.removedAt)),
    )
    .where(and(eq(audiences.workspaceId, workspaceId), isNull(audiences.deletedAt)))
    .orderBy(desc(audiences.createdAt), desc(audiences.id), asc(audienceTargets.platform));
  const byAudience = Map.groupBy(rows, ({ id }) => id);
  return [...byAudience.values()].flatMap((targets) => {
    const [first] = targets;
    const platforms = [...new Set(targets.map(({ platform }) => platform))].flatMap((platform) =>
      platform !== null && isAdPlatform(platform)
        ? [{ platform, state: accounts[platform].state }]
        : [],
    );
    return first === undefined ? [] : [{ id: first.id, name: first.name, platforms }];
  });
}

export async function readWorkflowContext(
  database: Reader,
  { workspaceId, platformsSetUp, webhooks, at }: ContextRequest,
): Promise<WorkflowContext> {
  const accounts = await findAccounts(database, { workspaceId, platformsSetUp });
  const [source, lists, audienceOptions, signals] = await Promise.all([
    readDataSource(database),
    listListOptions(database, workspaceId),
    listAudienceOptions(database, workspaceId, accounts),
    listSignalNames(database, workspaceId),
  ]);
  return {
    now: at,
    isSample: source?.dataKind === 'sample',
    lists,
    audiences: audienceOptions,
    signals,
    accounts: {
      hubspot: {
        state: accounts.hubspot.state,
        readsCompanies: mayReadCompanies(accounts.hubspot.scopes),
      },
      slack: { state: accounts.slack.state },
    },
    webhooks,
  };
}

function describeAccount({ state, name, signedOutAt }: Account) {
  return { state, name, since: signedOutAt?.toISOString() ?? null };
}

const bestFirst: readonly AccountState[] = [
  'connected',
  'signed_out',
  'not_connected',
  'not_set_up',
];

function describeAds(accounts: Record<Platform, Account>) {
  const states = adPlatforms.map((platform) => accounts[platform].state);
  return { state: bestFirst.find((state) => states.includes(state)) ?? 'not_set_up' };
}

export async function listPrices(database: Reader, workspaceId: string) {
  const [source, { leadMicros }] = await Promise.all([
    readDataSource(database),
    findDefaultLimits(database, workspaceId),
  ]);
  const setUp = source !== null && source.mode !== 'off';
  const describe = (output: LookupOutput) => ({
    priceMicros: mostForOneLead(output, leadMicros),
    exact: providerCatalog[output].length === 1,
    setUp,
  });
  return Object.fromEntries(lookupOutputs.map((output) => [output, describe(output)]));
}

async function findPlanLeft(database: Reader, workspaceId: string, at: Date) {
  const credits = await findCredits(database, { workspaceId, month: usageMonth(at) });
  if (credits === undefined) {
    throw new Error('The workspace does not exist');
  }
  const { allowanceMicros, reservedMicros, spentMicros } = credits;
  return toCredits({ spentMicros: spentMicros + reservedMicros, allowanceMicros }).left;
}

export async function readWorkflowOptions(
  database: Reader,
  { signingSecret, ...request }: ContextRequest & { signingSecret: string | null },
): Promise<
  Omit<WorkflowOptions, 'find'> & { find: Record<string, WorkflowOptions['find'][LookupOutput]> }
> {
  const { workspaceId, at } = request;
  const [context, accounts, find, left, signals] = await Promise.all([
    readWorkflowContext(database, request),
    findAccounts(database, request),
    listPrices(database, workspaceId),
    findPlanLeft(database, workspaceId, at),
    listWorkflowSignals(database, request),
  ]);
  return {
    isSample: context.isSample,
    lists: context.lists.map(({ columns, ...list }) => ({ ...list, columns: [...columns] })),
    audiences: context.audiences.map(({ platforms, ...audience }) => ({
      ...audience,
      platforms: [...platforms],
    })),
    signals,
    find,
    accounts: {
      hubspot: {
        ...describeAccount(accounts.hubspot),
        readsCompanies: context.accounts.hubspot.readsCompanies,
      },
      slack: describeAccount(accounts.slack),
    },
    ads: describeAds(accounts),
    webhooks: { ...context.webhooks, signingSecret },
    plan: { left },
  };
}

const nameFields = ['name', 'company', 'company_domain'] as const;

export async function listLeadOptions(
  database: Database,
  { search, ...sheet }: SheetReference & { search: string },
): Promise<{ rowId: string; name: string; company: string }[]> {
  if ((await findSheet(database, sheet)) === undefined) {
    return [];
  }
  const columns = await listLiveColumns(database, sheet.sheetId);
  const named = columns.filter(({ field }) => nameFields.some((name) => name === field));
  const read = (field: (typeof nameFields)[number]) =>
    sql<string>`coalesce(btrim(${valueOf(named.find((column) => column.field === field)?.key ?? -1)}), '')`;
  const company = sql<string>`coalesce(nullif(${read('company')}, ''), ${read('company_domain')})`;
  return database
    .select({ rowId: sheetRows.id, name: read('name'), company })
    .from(sheetRows)
    .where(and(liveRowsOf(sheet.sheetId), matchView({ filters: [], search }, named)))
    .orderBy(asc(sheetRows.position), asc(sheetRows.id))
    .limit(leadOptionCount);
}

export function listHandWorkflows(
  database: Reader,
  { workspaceId, sheetId }: SheetReference,
): Promise<{ id: string; name: string }[]> {
  const start = sql`${workflowVersions.definition} -> 'start'`;
  return database
    .select({ id: workflows.id, name: workflows.name })
    .from(workflows)
    .innerJoin(
      workflowVersions,
      and(
        eq(workflowVersions.workflowId, workflows.id),
        eq(workflowVersions.number, workflows.currentVersion),
      ),
    )
    .where(
      and(
        eq(workflows.workspaceId, workspaceId),
        isNull(workflows.deletedAt),
        isNotNull(workflows.enabledSince),
        sql`${start} ->> 'type' = 'by_hand'`,
        sql`coalesce(${start} ->> 'sheetId', ${sheetId}) = ${sheetId}`,
      ),
    )
    .orderBy(byName(workflows.name), asc(workflows.id));
}
