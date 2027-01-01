import { createHash } from 'node:crypto';
import type { ToolQuestion } from '@swift-wing/enrichment';
import { findNamedTool, normaliseToolText } from '@swift-wing/shared';
import type { FoundTool, ToolChoices } from '@swift-wing/shared';
import { and, count, eq, gt, lt, or, sql } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { toolCompanyCounts, toolSearches } from '../schema/index.ts';

const mostQuestionsADay = 20;

export type ToolAttempt = { text: string; attempt: number };

function isYoung(interval: string) {
  return gt(toolSearches.askedAt, sql`now() - ${interval}::interval`);
}

const isUsable = or(
  and(eq(toolSearches.status, 'done'), isYoung('7 days')),
  and(eq(toolSearches.status, 'counting'), isYoung('30 seconds')),
);

export async function openToolSearch(database: Database, text: string): Promise<ToolAttempt> {
  const [opened] = await database
    .insert(toolSearches)
    .values({ text })
    .onConflictDoUpdate({
      target: toolSearches.text,
      set: {
        status: 'counting',
        askedAt: sql`now()`,
        attempt: sql`${toolSearches.attempt} + 1`,
      },
      setWhere: sql`not (${isUsable})`,
    })
    .returning({ attempt: toolSearches.attempt });
  if (opened !== undefined) {
    return { text, attempt: opened.attempt };
  }
  const [current] = await database
    .select({ attempt: toolSearches.attempt })
    .from(toolSearches)
    .where(eq(toolSearches.text, text));
  return { text, attempt: current?.attempt ?? 1 };
}

export async function readToolSearch(
  database: Database,
  text: string,
): Promise<ToolChoices | undefined> {
  const [search] = await database
    .select({ status: toolSearches.status, tools: toolSearches.tools })
    .from(toolSearches)
    .where(eq(toolSearches.text, text));
  if (search?.status !== 'done') {
    return search === undefined ? undefined : { status: search.status };
  }
  const tools = search.tools
    .filter((tool) => findNamedTool(search.tools, tool.name) === tool)
    .map(({ companyCount, name }) => ({ name, companyCount }));
  return { status: 'done', tools };
}

export async function findKnownTools(database: Database, text: string) {
  const [search] = await database
    .select({ tools: toolSearches.tools })
    .from(toolSearches)
    .where(and(eq(toolSearches.text, text), eq(toolSearches.status, 'done'), isYoung('7 days')));
  return search?.tools;
}

export async function closeToolSearch(
  database: Database,
  { attempt, text, tools }: ToolAttempt & { tools: FoundTool[] | null },
) {
  await database
    .update(toolSearches)
    .set(tools === null ? { status: 'failed' } : { status: 'done', tools })
    .where(
      and(
        eq(toolSearches.text, text),
        eq(toolSearches.attempt, attempt),
        eq(toolSearches.status, 'counting'),
      ),
    );
}

export type ToolCompanyCount = { total: number; domains: string[] };

function hashQuestion({ countryCodes, domains, employees, tools }: ToolQuestion) {
  const names = [...new Set(tools.map(normaliseToolText))].toSorted();
  const { max = null, min = null } = employees;
  const question = [names, countryCodes, domains, min, max];
  return createHash('sha256').update(JSON.stringify(question)).digest('hex');
}

export async function findToolCompanyCount(
  database: Database,
  question: ToolQuestion,
): Promise<ToolCompanyCount | undefined> {
  const [known] = await database
    .select({ total: toolCompanyCounts.total, domains: toolCompanyCounts.domains })
    .from(toolCompanyCounts)
    .where(
      and(
        eq(toolCompanyCounts.questionHash, hashQuestion(question)),
        gt(toolCompanyCounts.askedAt, sql`now() - interval '7 days'`),
      ),
    );
  return known;
}

export async function saveToolCompanyCount(
  database: Database,
  question: ToolQuestion,
  found: ToolCompanyCount & { workspaceId: string; costMicros: number },
) {
  await database
    .insert(toolCompanyCounts)
    .values({ questionHash: hashQuestion(question), ...found })
    .onConflictDoUpdate({
      target: toolCompanyCounts.questionHash,
      set: { ...found, askedAt: sql`now()` },
    });
}

export async function mayAskAboutTools(
  database: Database,
  { question, workspaceId }: { question: ToolQuestion; workspaceId: string },
): Promise<boolean> {
  if ((await findToolCompanyCount(database, question)) !== undefined) {
    return true;
  }
  const [asked] = await database
    .select({ total: count() })
    .from(toolCompanyCounts)
    .where(
      and(
        eq(toolCompanyCounts.workspaceId, workspaceId),
        gt(toolCompanyCounts.askedAt, sql`now() - interval '1 day'`),
      ),
    );
  return (asked?.total ?? 0) < mostQuestionsADay;
}

export async function purgeToolSearches(database: Database, { before }: { before: Date }) {
  await database.delete(toolSearches).where(lt(toolSearches.askedAt, before));
  await database.delete(toolCompanyCounts).where(lt(toolCompanyCounts.askedAt, before));
}
