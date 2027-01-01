import { closeToolSearch } from '@swift-wing/database';
import type { Database, ToolAttempt } from '@swift-wing/database';
import { signalChecksTag } from '@swift-wing/enrichment/treg';
import type { TregClient } from '@swift-wing/enrichment/treg';
import { readSearchOutcome } from '../read-search-outcome.ts';

type ToolContext = { database: Database; treg: TregClient; now: () => Date };

const longestDelayMs = 10_000;

export function createToolSearchActivities({ database, now, treg }: ToolContext) {
  return {
    async findTools(search: ToolAttempt): Promise<void> {
      const outcome = await treg.findTools({ workspaceId: signalChecksTag, text: search.text });
      const tools = readSearchOutcome(outcome, { now: now(), longestDelayMs });
      await closeToolSearch(database, { ...search, tools });
    },
    failToolSearch: (search: ToolAttempt) => closeToolSearch(database, { ...search, tools: null }),
  };
}

export type ToolSearchActivities = ReturnType<typeof createToolSearchActivities>;
