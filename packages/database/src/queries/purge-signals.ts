import { and, inArray, isNotNull, lt } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { signalHits, signalViews, trackedSignals } from '../schema/index.ts';

const batchSize = 5000;

export async function purgeSignals(
  database: Database,
  { deletedBefore, hitsBefore }: { deletedBefore: Date; hitsBefore: Date },
): Promise<void> {
  const old = database
    .select({ id: signalHits.id })
    .from(signalHits)
    .where(lt(signalHits.createdAt, hitsBefore))
    .limit(batchSize);
  let removed: number;
  do {
    const { rowCount } = await database.delete(signalHits).where(inArray(signalHits.id, old));
    removed = rowCount ?? 0;
  } while (removed === batchSize);
  await database
    .delete(trackedSignals)
    .where(and(isNotNull(trackedSignals.deletedAt), lt(trackedSignals.deletedAt, deletedBefore)));
  await database.delete(signalViews).where(lt(signalViews.seenAt, hitsBefore));
}
