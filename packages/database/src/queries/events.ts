import type { Transaction } from '../create-database.ts';
import { events } from '../schema/index.ts';
import type { eventKind, outputKind, verification } from '../schema/index.ts';

type EventKind = (typeof eventKind.enumValues)[number];
type OutputKind = (typeof outputKind.enumValues)[number];
type Verification = (typeof verification.enumValues)[number];

export type EventCause = { workflowId: string; stepId: string; depth: number };

export type NewEvent = {
  workspaceId: string;
  sheetId: string;
  rowIds: readonly string[];
  cause?: EventCause;
} & (
  | { kind: Extract<EventKind, 'lead_joined_list' | 'lead_left_list'> }
  | {
      kind: Extract<EventKind, 'value_found'>;
      output: OutputKind;
      verification: Verification | null;
      runId: string;
    }
  | {
      kind: Extract<EventKind, 'lookup_found_nothing'>;
      output: OutputKind;
      runId: string;
    }
  | { kind: Extract<EventKind, 'signal_happened'>; signalId: string }
);

const maximumRows = 500;

function* splitRows({ rowIds, cause, ...event }: NewEvent) {
  const origin =
    cause === undefined
      ? {}
      : { workflowId: cause.workflowId, stepId: cause.stepId, depth: cause.depth + 1 };
  for (let start = 0; start < rowIds.length; start += maximumRows) {
    yield { ...event, ...origin, rowIds: rowIds.slice(start, start + maximumRows) };
  }
}

export async function recordEvents(
  transaction: Transaction,
  newEvents: readonly NewEvent[],
): Promise<string[]> {
  const values = newEvents.flatMap((event) => [...splitRows(event)]);
  if (values.length === 0) {
    return [];
  }
  const recorded = await transaction.insert(events).values(values).returning({ id: events.id });
  return recorded.map(({ id }) => id);
}
