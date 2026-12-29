import { sharedStoreHosts, technologySlugs } from '@swift-wing/shared';
import type { SiteCheck } from '@swift-wing/shared';
import { and, asc, eq, gt, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import {
  leads,
  liveListLeads,
  sheets,
  siteChecks,
  technologyChanges,
  technologyFacts,
  trackedSignals,
  workspaces,
} from '../schema/index.ts';
import { readNextFact } from './technology-facts.ts';
import type { Fact, NextFact } from './technology-facts.ts';

const dayMs = 24 * 60 * 60 * 1000;
const checkEveryMs = 7 * dayMs;
const baselineLastsMs = 30 * dayMs;
const claimLock = 'site checks';

export type CheckClaim = { round: string; domains: string[] };
export type DomainCheck = {
  domain: string;
  round: string;
  at: Date;
  check: Pick<SiteCheck, 'countryHint' | 'isCut' | 'state' | 'technologies'> | null;
};

const unlikeDomain = '[^a-z0-9.-]|^[.]|[.]$|[.][.]';
const longLabel = '[^.]{64}';
export const canBeChecked = sql`length(domain) between 3 and 253 and strpos(domain, '.') > 0
  and domain !~ ${unlikeDomain} and (length(domain) < 64 or domain !~ ${longLabel})
  and domain <> all(${sql.param([...sharedStoreHosts])}::text[])`;

export function selectListedDomains(isChosen: SQL | undefined) {
  return sql`(
    with chosen as (select ${sheets.id} as sheet_id from ${sheets} where ${isChosen}),
    listed as (
      select chosen.sheet_id, ${leads.companyDomain} as domain
      from chosen inner join ${leads} on ${leads.sheetId} = chosen.sheet_id
      union
      select chosen.sheet_id, ${leads.companyDomain} as domain
      from chosen
      inner join ${liveListLeads} on ${liveListLeads.sheetId} = chosen.sheet_id
      inner join ${leads} on ${leads.rowId} = ${liveListLeads.sourceRowId}
    )
    select sheet_id, domain from listed where ${canBeChecked}
  )`;
}

export function selectCompaniesWithoutWebsite(isChosen: SQL | undefined) {
  return sql`(
    with chosen as (select ${sheets.id} as sheet_id from ${sheets} where ${isChosen}),
    listed as (
      select chosen.sheet_id, ${leads.company} as company, ${leads.companyDomain} as domain
      from chosen inner join ${leads} on ${leads.sheetId} = chosen.sheet_id
      union all
      select chosen.sheet_id, ${leads.company} as company, ${leads.companyDomain} as domain
      from chosen
      inner join ${liveListLeads} on ${liveListLeads.sheetId} = chosen.sheet_id
      inner join ${leads} on ${leads.rowId} = ${liveListLeads.sourceRowId}
    )
    select sheet_id, lower(trim(company)) as company from listed
    where trim(company) <> ''
    group by sheet_id, lower(trim(company))
    having not bool_or(coalesce(${canBeChecked}, false))
  )`;
}

export function selectWatchedDomains(isWatched: SQL | undefined) {
  return sql`(
    with watching as (
      select ${trackedSignals.sheetId} as sheet_id, ${trackedSignals.id} as signal_id
      from ${trackedSignals}
      inner join ${sheets} on ${sheets.id} = ${trackedSignals.sheetId} and ${sheets.deletedAt} is null
      inner join ${workspaces} on ${workspaces.id} = ${trackedSignals.workspaceId}
        and ${workspaces.deletedAt} is null
      where ${and(eq(trackedSignals.kind, 'technology_changed'), isNull(trackedSignals.siteId), isNull(trackedSignals.deletedAt), isWatched)}
    ), listed as (
      select watching.signal_id, ${leads.companyDomain} as domain
      from watching inner join ${leads} on ${leads.sheetId} = watching.sheet_id
      union
      select watching.signal_id, ${leads.companyDomain} as domain
      from watching
      inner join ${liveListLeads} on ${liveListLeads.sheetId} = watching.sheet_id
      inner join ${leads} on ${leads.rowId} = ${liveListLeads.sourceRowId}
    )
    select signal_id, domain from listed
    where ${canBeChecked}
  )`;
}

const isOn = sql`${trackedSignals.enabledSince} is not null`;

export async function seedSiteChecks(database: Database, { at }: { at: Date }): Promise<number> {
  const { rowCount } = await database.execute(sql`
    insert into ${siteChecks} (domain, next_check_at)
    select distinct watched.domain, ${at.toISOString()}::timestamptz
    from ${selectWatchedDomains(isOn)} as watched
    where not exists (
      select 1 from ${siteChecks} where ${siteChecks.domain} = watched.domain
    )
    on conflict do nothing`);
  return rowCount ?? 0;
}

function isClaimed(at: Date) {
  return gt(siteChecks.claimedUntil, at);
}

export function claimSiteChecks(
  database: Database,
  { at, until, limit, round }: { at: Date; until: Date; limit: number; round: string },
): Promise<string[]> {
  return database.transaction(async (transaction) => {
    await transaction.execute(sql`select pg_advisory_xact_lock(hashtextextended(${claimLock}, 0))`);
    if ((await transaction.$count(siteChecks, isClaimed(at))) > 0) {
      return [];
    }
    const watched = sql`select domain from ${selectWatchedDomains(isOn)} as watched`;
    const due = await transaction
      .select({ domain: siteChecks.domain })
      .from(siteChecks)
      .where(and(lte(siteChecks.nextCheckAt, at), sql`${siteChecks.domain} in (${watched})`))
      .orderBy(asc(siteChecks.nextCheckAt), asc(siteChecks.domain))
      .limit(limit)
      .for('no key update', { skipLocked: true });
    const domains = due.map(({ domain }) => domain);
    if (domains.length > 0) {
      await transaction
        .update(siteChecks)
        .set({ round, claimedUntil: until })
        .where(inArray(siteChecks.domain, domains));
    }
    return domains;
  });
}

export async function releaseSiteChecks(
  database: Pick<Database, 'update'>,
  { round, domains }: CheckClaim,
): Promise<void> {
  if (domains.length > 0) {
    await database
      .update(siteChecks)
      .set({ claimedUntil: null, round: null })
      .where(and(eq(siteChecks.round, round), inArray(siteChecks.domain, domains)));
  }
}

export async function postponeSiteCheck(
  database: Pick<Database, 'update'>,
  { domain, round, until }: { domain: string; round: string; until: Date },
): Promise<void> {
  await database
    .update(siteChecks)
    .set({ claimedUntil: null, round: null, nextCheckAt: until })
    .where(and(eq(siteChecks.round, round), eq(siteChecks.domain, domain)));
}

async function lockCheck(transaction: Transaction, { domain, round }: DomainCheck) {
  const [found] = await transaction
    .select()
    .from(siteChecks)
    .where(
      and(
        eq(siteChecks.domain, domain),
        eq(siteChecks.round, round),
        sql`${siteChecks.claimedUntil} is not null`,
      ),
    )
    .for('no key update');
  return found;
}

function readFacts(
  before: ReadonlyMap<string, Fact>,
  { at, technologies }: { at: Date; technologies: readonly string[] },
  isBaseline: boolean,
) {
  return technologySlugs.map((technology) => ({
    technology,
    ...readNextFact(before.get(technology), {
      ...{ at, isBaseline },
      isSeen: technologies.includes(technology),
    }),
  }));
}

async function saveFacts(
  transaction: Transaction,
  { domain, round, at }: DomainCheck,
  facts: readonly (NextFact & { technology: string })[],
) {
  if (facts.length === 0) {
    return;
  }
  await transaction
    .insert(technologyFacts)
    .values(facts.map(({ fact, technology }) => ({ ...fact, domain, technology })))
    .onConflictDoUpdate({
      target: [technologyFacts.domain, technologyFacts.technology],
      set: {
        isUsed: sql`excluded.is_used`,
        episode: sql`excluded.episode`,
        firstSeenAt: sql`excluded.first_seen_at`,
        lastSeenAt: sql`excluded.last_seen_at`,
        missingSince: sql`excluded.missing_since`,
      },
    });
  const changes = facts.flatMap(({ change, fact: { episode }, technology }) =>
    change === null ? [] : [{ change, domain, episode, round, technology, detectedAt: at }],
  );
  if (changes.length > 0) {
    await transaction
      .insert(technologyChanges)
      .values(changes)
      .onConflictDoUpdate({
        target: [
          technologyChanges.domain,
          technologyChanges.technology,
          technologyChanges.change,
          technologyChanges.episode,
        ],
        set: { round, detectedAt: at, refusedAt: null },
        setWhere: sql`${technologyChanges.refusedAt} is not null`,
      });
  }
}

function isLongAgo(succeededAt: Date, at: Date) {
  return at.getTime() - succeededAt.getTime() > baselineLastsMs;
}

function isWhole({ isCut, state }: Checked['check'], succeededAt: Date | null, at: Date) {
  const isStale = succeededAt !== null && isLongAgo(succeededAt, at);
  return state === 'live' && !(isCut === true && isStale);
}

type Checked = Omit<DomainCheck, 'check'> & { check: NonNullable<DomainCheck['check']> };

async function saveSuccess(
  transaction: Transaction,
  { check, ...place }: Checked,
  succeededAt: Date | null,
) {
  const { at, domain } = place;
  const isBaseline = succeededAt === null || isLongAgo(succeededAt, at);
  const isPart = check.isCut === true;
  const known = await transaction
    .select()
    .from(technologyFacts)
    .where(eq(technologyFacts.domain, domain));
  const before = new Map<string, Fact>(known.map((fact) => [fact.technology, fact]));
  const facts = readFacts(before, { at, technologies: check.technologies }, isBaseline);
  const certain = facts.filter(
    ({ technology }) => !isPart || check.technologies.some((slug) => slug === technology),
  );
  await saveFacts(transaction, { ...place, check }, certain);
}

export function saveSiteCheck(database: Database, checked: DomainCheck): Promise<boolean> {
  const { at, check, domain } = checked;
  return database.transaction(async (transaction) => {
    const before = await lockCheck(transaction, checked);
    if (before === undefined) {
      return false;
    }
    const { succeededAt } = before;
    const isLive = check !== null && isWhole(check, succeededAt, at);
    await transaction
      .update(siteChecks)
      .set({
        state: check?.state ?? 'blocked',
        checkedAt: at,
        nextCheckAt: new Date(at.getTime() + checkEveryMs),
        claimedUntil: null,
        ...(check === null || check.isCut === true ? { technologies: null } : {}),
        ...(isLive
          ? {
              countryHint: check.countryHint,
              firstSucceededAt: before.firstSucceededAt ?? at,
              succeededAt: at,
            }
          : {}),
      })
      .where(eq(siteChecks.domain, domain));
    if (isLive) {
      await saveSuccess(transaction, { ...checked, check }, succeededAt);
    }
    return true;
  });
}

export async function purgeSiteChecks(
  database: Database,
  { checksBefore, changesBefore }: { checksBefore: Date; changesBefore: Date },
): Promise<void> {
  const watched = sql`select domain from ${selectWatchedDomains(undefined)} as watched`;
  await database
    .delete(siteChecks)
    .where(
      and(
        or(
          lte(siteChecks.checkedAt, checksBefore),
          and(isNull(siteChecks.checkedAt), lte(siteChecks.nextCheckAt, checksBefore)),
        ),
        sql`${siteChecks.domain} not in (${watched})`,
      ),
    );
  await database.delete(technologyChanges).where(lte(technologyChanges.detectedAt, changesBefore));
}
