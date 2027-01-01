import { findKnownTools, findToolCompanyCount, saveToolCompanyCount } from '@swift-wing/database';
import type { ToolCompanyCount } from '@swift-wing/database';
import type { ToolQuestion } from '@swift-wing/enrichment';
import { findNamedTool, normaliseToolText } from '@swift-wing/shared';
import type { BuildContext } from '../list-build-activities.ts';
import { readSearchOutcome } from '../read-search-outcome.ts';

type ToolContext = Pick<BuildContext, 'database' | 'now' | 'treg'>;
type Asker = { workspaceId: string; searchId: string };

const longestDelayMs = 60_000;
const nowhere: ToolCompanyCount = { total: 0, domains: [] };

export async function findToolSlugs(
  { database, now, treg }: ToolContext,
  { names, workspaceId }: { names: readonly string[]; workspaceId: string },
) {
  const slugs = await Promise.all(
    names.map(async (name) => {
      const text = normaliseToolText(name);
      const tools =
        (await findKnownTools(database, text)) ??
        readSearchOutcome(await treg.findTools({ workspaceId, text }), {
          now: now(),
          longestDelayMs,
        });
      return findNamedTool(tools, text)?.slug;
    }),
  );
  return [...new Set(slugs.filter((slug) => slug !== undefined))].toSorted();
}

export async function countToolCompanies(
  context: ToolContext,
  question: ToolQuestion,
  { searchId, workspaceId }: Asker,
): Promise<ToolCompanyCount> {
  const { database, now, treg } = context;
  const known = await findToolCompanyCount(database, question);
  if (known !== undefined) {
    return known;
  }
  const { tools: names, ...place } = question;
  const slugs = await findToolSlugs(context, { names, workspaceId });
  if (slugs.length === 0) {
    return nowhere;
  }
  const outcome = await treg.searchToolCompanies({
    workspaceId,
    query: { ...place, slugs },
    limit: 1,
    page: 0,
    purpose: 'preview',
    idempotencyKey: `${searchId}-tools`,
  });
  const { domains, total } = readSearchOutcome(outcome, { now: now(), longestDelayMs });
  const costMicros = 'charge' in outcome ? outcome.charge.micros : 0;
  await saveToolCompanyCount(database, question, { workspaceId, total, domains, costMicros });
  return { total, domains };
}
