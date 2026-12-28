import { and, asc, eq, inArray, lte, or, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { workflowDigests, workflowStepResults } from '../schema/index.ts';

const quietMs = 5 * 60_000;
const longestMs = 60 * 60_000;

type NewMember = {
  workflowId: string;
  versionId: string;
  stepId: string;
  resultId: string;
  at: Date;
};

async function touchOpenDigest(
  transaction: Transaction,
  { versionId, stepId, at }: Omit<NewMember, 'resultId'>,
) {
  const [open] = await transaction
    .update(workflowDigests)
    .set({
      lastLeadAt: sql`greatest(${workflowDigests.lastLeadAt}, ${at.toISOString()}::timestamptz)`,
    })
    .where(
      and(
        eq(workflowDigests.versionId, versionId),
        eq(workflowDigests.stepId, stepId),
        eq(workflowDigests.status, 'open'),
      ),
    )
    .returning({ id: workflowDigests.id });
  return open?.id;
}

async function openDigest(
  transaction: Transaction,
  { workflowId, versionId, stepId, at }: Omit<NewMember, 'resultId'>,
) {
  const [opened] = await transaction
    .insert(workflowDigests)
    .values({ workflowId, versionId, stepId, openedAt: at, lastLeadAt: at })
    .onConflictDoNothing()
    .returning({ id: workflowDigests.id });
  return opened?.id;
}

export async function joinDigest(transaction: Transaction, member: NewMember): Promise<string> {
  let digestId: string | undefined;
  while (digestId === undefined) {
    digestId =
      (await touchOpenDigest(transaction, member)) ?? (await openDigest(transaction, member));
  }
  await transaction
    .update(workflowStepResults)
    .set({ digestId })
    .where(eq(workflowStepResults.id, member.resultId));
  return digestId;
}

function findDue({ openedAt, lastLeadAt }: { openedAt: Date; lastLeadAt: Date }) {
  return Math.min(openedAt.getTime() + longestMs, lastLeadAt.getTime() + quietMs);
}

export type DigestState = { kind: 'gather'; waitMs: number } | { kind: 'post' } | { kind: 'ended' };

export function closeDigest(
  database: Database,
  { digestId, at }: { digestId: string; at: Date },
): Promise<DigestState> {
  return database.transaction(async (transaction): Promise<DigestState> => {
    const [digest] = await transaction
      .select()
      .from(workflowDigests)
      .where(eq(workflowDigests.id, digestId))
      .for('update');
    if (digest === undefined || digest.status === 'posted' || digest.status === 'failed') {
      return { kind: 'ended' };
    }
    const waitMs = findDue(digest) - at.getTime();
    if (digest.status === 'open' && waitMs > 0) {
      return { kind: 'gather', waitMs };
    }
    await transaction
      .update(workflowDigests)
      .set({ status: 'posting' })
      .where(eq(workflowDigests.id, digestId));
    return { kind: 'post' };
  });
}

export async function listOverdueDigests(
  database: Database,
  { at, limit }: { at: Date; limit: number },
): Promise<string[]> {
  const quietSince = new Date(at.getTime() - quietMs - 2 * 60_000);
  const found = await database
    .select({ id: workflowDigests.id })
    .from(workflowDigests)
    .where(
      and(
        inArray(workflowDigests.status, ['open', 'posting']),
        or(
          lte(workflowDigests.lastLeadAt, quietSince),
          lte(workflowDigests.openedAt, new Date(at.getTime() - longestMs - 2 * 60_000)),
        ),
      ),
    )
    .orderBy(asc(workflowDigests.openedAt))
    .limit(limit);
  return found.map(({ id }) => id);
}
