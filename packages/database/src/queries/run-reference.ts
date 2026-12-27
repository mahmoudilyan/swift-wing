import { and, eq } from 'drizzle-orm';
import { runs, sheets } from '../schema/index.ts';

export type RunReference = { workspaceId: string; runId: string };

export function ownsRun({ workspaceId, runId }: RunReference) {
  return and(eq(runs.id, runId), eq(sheets.workspaceId, workspaceId));
}
