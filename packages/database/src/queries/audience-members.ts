import { and, asc, eq, gt, inArray, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { audienceMembers, audienceSyncs, audienceTargets } from '../schema/index.ts';
import { isOneOf } from './id-lists.ts';

type SyncReference = { targetId: string; syncId: string };
type PlanReference = { targetId: string; planId: string };

export type PlannedMember = {
  memberKey: string;
  identifiers: readonly string[];
  details: string;
  detailsHash: string;
};

export type BatchMember = {
  id: string;
  details: string | null;
  sentDetails: string | null;
  identifiers: string[];
};

const { state, details, detailsHash, sentDetails, sentAt, seenIn, identifiers } = audienceMembers;
const batchFields = { id: audienceMembers.id, details, sentDetails, identifiers };

const noPlan = '00000000-0000-0000-0000-000000000000';

export async function startPlan(
  database: Pick<Database, 'update'>,
  { targetId, planId }: PlanReference,
): Promise<void> {
  await database
    .update(audienceMembers)
    .set({ seenIn: noPlan })
    .where(and(eq(audienceMembers.targetId, targetId), eq(seenIn, planId)));
}

function chooseState(resendBefore: Date | null) {
  const isSame = sql`${detailsHash} is not distinct from excluded.details_hash`;
  const isOld = sql`coalesce(${sentAt} < ${resendBefore?.toISOString() ?? null}::timestamptz, false)`;
  return sql`(case
    when ${state} = 'sent' and ${isSame} and not ${isOld} then 'sent'
    when ${state} = 'sent' and ${isSame} then 'pending_add'
    when ${state} = 'refused' and ${isSame} then 'refused'
    when ${state} = 'pending_replace' then 'pending_replace'
    when ${isSame} or ${sentDetails} is null then 'pending_add'
    else 'pending_replace'
  end)::audience_member_state`;
}

function chooseDetails() {
  return sql`case
    when ${detailsHash} = excluded.details_hash
      and split_part(${details}, '.', 2) = split_part(excluded.details, '.', 2)
    then ${details} else excluded.details end`;
}

export async function planMembers(
  database: Pick<Database, 'insert'>,
  {
    targetId,
    planId,
    members,
    resendBefore,
  }: PlanReference & { members: readonly PlannedMember[]; resendBefore: Date | null },
): Promise<void> {
  const unique = [...new Map(members.toReversed().map((member) => [member.memberKey, member]))];
  if (unique.length === 0) {
    return;
  }
  const planned = sql`jsonb_to_recordset(${JSON.stringify(unique.map(([, member]) => member))}::jsonb)
    as planned("memberKey" text, "identifiers" text[], "details" text, "detailsHash" text)`;
  await database
    .insert(audienceMembers)
    .select(
      sql`select uuidv7(), ${targetId}::uuid, planned."memberKey", planned."identifiers",
        'pending_add'::audience_member_state, planned."details", planned."detailsHash",
        null::text, ${planId}::uuid, null::timestamptz from ${planned}`,
    )
    .onConflictDoUpdate({
      target: [audienceMembers.targetId, audienceMembers.memberKey],
      set: {
        state: chooseState(resendBefore),
        details: chooseDetails(),
        detailsHash: sql`excluded.details_hash`,
        identifiers: sql`case when ${sentDetails} is null then excluded.identifiers
          else array(select distinct unnest(${identifiers} || excluded.identifiers)) end`,
        seenIn: sql`excluded.seen_in`,
      },
      setWhere: ne(seenIn, sql`excluded.seen_in`),
    });
}

const wasSent = and(isNotNull(sentAt), isNotNull(sentDetails));

export function listSentMembers(
  database: Pick<Database, 'select'>,
  { targetId, planId, after, limit }: PlanReference & { after: string | null; limit: number },
): Promise<BatchMember[]> {
  return database
    .select(batchFields)
    .from(audienceMembers)
    .where(
      and(
        eq(audienceMembers.targetId, targetId),
        ne(seenIn, planId),
        wasSent,
        after === null ? undefined : gt(audienceMembers.id, after),
      ),
    )
    .orderBy(asc(audienceMembers.id))
    .limit(limit);
}

export async function keepMembers(
  database: Pick<Database, 'update'>,
  { targetId, planId, memberIds }: PlanReference & { memberIds: readonly string[] },
): Promise<void> {
  await database
    .update(audienceMembers)
    .set({
      state: sql`(case when ${state} = 'refused' then 'refused' else 'sent' end)::audience_member_state`,
      details: null,
      detailsHash: sql`case when ${state} in ('sent', 'refused') then ${detailsHash} end`,
      seenIn: planId,
    })
    .where(
      and(eq(audienceMembers.targetId, targetId), isOneOf(audienceMembers.id, memberIds), wasSent),
    );
}

export async function hasMembersToAdd(
  database: Pick<Database, 'select'>,
  targetId: string,
): Promise<boolean> {
  const found = await database
    .select({ id: audienceMembers.id })
    .from(audienceMembers)
    .where(
      and(
        eq(audienceMembers.targetId, targetId),
        inArray(state, ['pending_add', 'pending_replace']),
      ),
    )
    .limit(1);
  return found.length > 0;
}

const removing = {
  state: 'pending_remove' as const,
  details: null,
  detailsHash: sql`case when ${state} = 'pending_replace' then null else ${detailsHash} end`,
};

export async function planOptOuts(
  database: Pick<Database, 'update'>,
  { targetId, planId, identifiers: optedOut }: PlanReference & { identifiers: readonly string[] },
): Promise<void> {
  await database
    .update(audienceMembers)
    .set({ ...removing, seenIn: planId })
    .where(
      and(
        eq(audienceMembers.targetId, targetId),
        isNotNull(sentDetails),
        sql`${identifiers} && ${sql.param([...optedOut])}::text[]`,
      ),
    );
}

export async function removeUnseenMembers(
  transaction: Transaction,
  { targetId, planId }: PlanReference,
): Promise<void> {
  const isUnseen = and(eq(audienceMembers.targetId, targetId), ne(seenIn, planId));
  await transaction.delete(audienceMembers).where(and(isUnseen, isNull(sentDetails)));
  await transaction.update(audienceMembers).set(removing).where(isUnseen);
}

export async function countPlannedMembers(
  transaction: Transaction,
  { targetId, planId }: PlanReference,
) {
  const [found] = await transaction
    .select({
      usable: sql`count(*) filter (where ${seenIn} = ${planId})`.mapWith(Number),
      changes: sql`coalesce(sum(case ${state}
        when 'pending_add' then (${sentAt} is null)::integer
        when 'pending_remove' then (${sentAt} is not null)::integer
        when 'pending_replace' then 1 + (${sentAt} is not null)::integer
        else 0 end), 0)`.mapWith(Number),
    })
    .from(audienceMembers)
    .where(eq(audienceMembers.targetId, targetId));
  return found ?? { usable: 0, changes: 0 };
}

export function listMembersToRemove(
  database: Pick<Database, 'select'>,
  { targetId, limit, planId }: { targetId: string; limit: number; planId?: string },
): Promise<BatchMember[]> {
  return database
    .select(batchFields)
    .from(audienceMembers)
    .where(
      and(
        eq(audienceMembers.targetId, targetId),
        planId === undefined
          ? inArray(state, ['pending_remove', 'pending_replace'])
          : and(eq(state, 'pending_remove'), eq(seenIn, planId)),
      ),
    )
    .orderBy(asc(audienceMembers.id))
    .limit(limit);
}

export async function startAddingMembers(
  database: Database,
  { targetId, syncId, limit }: SyncReference & { limit: number },
): Promise<BatchMember[]> {
  return database.transaction(async (transaction) => {
    if (!(await lockSync(transaction, { targetId, syncId }))) {
      return [];
    }
    const next = transaction
      .select({ id: audienceMembers.id })
      .from(audienceMembers)
      .where(
        and(eq(audienceMembers.targetId, targetId), eq(state, 'pending_add'), isNotNull(details)),
      )
      .orderBy(asc(audienceMembers.id))
      .limit(limit);
    return transaction
      .update(audienceMembers)
      .set({ sentDetails: sql`${details}` })
      .where(inArray(audienceMembers.id, next))
      .returning(batchFields);
  });
}

async function lockSync(
  transaction: Transaction,
  { targetId, syncId }: Pick<SentBatch, 'syncId' | 'targetId'>,
) {
  const [target] = await transaction
    .select({ externalAudienceId: audienceTargets.externalAudienceId })
    .from(audienceTargets)
    .where(eq(audienceTargets.id, targetId))
    .for('no key update');
  if (syncId === null) {
    return target;
  }
  const [sync] = await transaction
    .select({ id: audienceSyncs.id })
    .from(audienceSyncs)
    .where(
      and(
        eq(audienceSyncs.id, syncId),
        eq(audienceSyncs.targetId, targetId),
        eq(audienceSyncs.status, 'running'),
      ),
    )
    .for('no key update');
  return sync === undefined ? undefined : target;
}

type SentBatch = {
  targetId: string;
  syncId: string | null;
  externalAudienceId: string;
  memberIds: readonly string[];
  requestId: string | undefined;
  at: Date;
};

async function recordBatch(
  transaction: Transaction,
  { targetId, syncId, requestId, at }: SentBatch,
  counts: { added?: number; removed?: number; refused?: number },
) {
  const { added = 0, removed = 0, refused = 0 } = counts;
  if (syncId === null) {
    return;
  }
  await transaction
    .update(audienceSyncs)
    .set({
      addedCount: sql`${audienceSyncs.addedCount} + ${added}`,
      removedCount: sql`${audienceSyncs.removedCount} + ${removed}`,
      refusedCount: sql`${audienceSyncs.refusedCount} + ${refused}`,
      ...(requestId === undefined
        ? {}
        : {
            externalRequestIds: sql`array_append(${audienceSyncs.externalRequestIds}, ${requestId})`,
          }),
    })
    .where(eq(audienceSyncs.id, syncId));
  await transaction
    .update(audienceTargets)
    .set({ waitingSince: at })
    .where(eq(audienceTargets.id, targetId));
}

function saveBatch(
  database: Database,
  batch: SentBatch,
  save: (transaction: Transaction) => Promise<Parameters<typeof recordBatch>[2]>,
): Promise<boolean> {
  return database.transaction(async (transaction) => {
    const target = await lockSync(transaction, batch);
    if (target?.externalAudienceId !== batch.externalAudienceId) {
      return false;
    }
    await recordBatch(transaction, batch, await save(transaction));
    return true;
  });
}

function areInBatch({ targetId, memberIds }: SentBatch) {
  return and(eq(audienceMembers.targetId, targetId), isOneOf(audienceMembers.id, memberIds));
}

export function saveRemovedMembers(database: Database, batch: SentBatch): Promise<boolean> {
  return saveBatch(database, batch, async (transaction) => {
    const gone = await transaction
      .select({ identifiers, sentAt })
      .from(audienceMembers)
      .where(and(areInBatch(batch), inArray(state, ['pending_remove', 'pending_replace'])));
    await transaction
      .delete(audienceMembers)
      .where(and(areInBatch(batch), eq(state, 'pending_remove')));
    await transaction
      .update(audienceMembers)
      .set({ state: 'pending_add', sentDetails: null, sentAt: null })
      .where(and(areInBatch(batch), eq(state, 'pending_replace')));
    const shared = gone.flatMap((member) => member.identifiers);
    await transaction
      .update(audienceMembers)
      .set({
        state: sql`(case when ${details} is null then 'sent' else 'pending_add' end)::audience_member_state`,
        detailsHash: sql`case when ${details} is not null then ${detailsHash} end`,
      })
      .where(
        and(
          eq(audienceMembers.targetId, batch.targetId),
          eq(state, 'sent'),
          sql`${identifiers} && ${sql.param(shared)}::text[]`,
        ),
      );
    return { removed: gone.filter((member) => member.sentAt !== null).length };
  });
}

export function saveAddedMembers(
  database: Database,
  { refusedMemberIds, ...batch }: SentBatch & { refusedMemberIds: readonly string[] },
): Promise<boolean> {
  return saveBatch(database, batch, async (transaction) => {
    const isAdding = and(areInBatch(batch), eq(state, 'pending_add'));
    const refused = await transaction
      .update(audienceMembers)
      .set({
        state: 'refused',
        sentDetails: sql`case when ${sentAt} is null then null else ${sentDetails} end`,
      })
      .where(and(isAdding, isOneOf(audienceMembers.id, refusedMemberIds)))
      .returning({ id: audienceMembers.id });
    const [counted] = await transaction
      .select({ added: sql`count(*)`.mapWith(Number) })
      .from(audienceMembers)
      .where(and(isAdding, isNull(sentAt)));
    await transaction
      .update(audienceMembers)
      .set({ state: 'sent', sentAt: batch.at })
      .where(isAdding);
    return { added: counted?.added ?? 0, refused: refused.length };
  });
}

export async function resendMembers(transaction: Transaction, targetId: string): Promise<void> {
  await transaction
    .update(audienceMembers)
    .set({ state: 'pending_add' })
    .where(and(eq(audienceMembers.targetId, targetId), eq(state, 'sent')));
}

export async function forgetSentMembers(transaction: Transaction, targetId: string): Promise<void> {
  await transaction
    .delete(audienceMembers)
    .where(and(eq(audienceMembers.targetId, targetId), eq(state, 'pending_remove')));
  await transaction
    .update(audienceMembers)
    .set({ state: 'pending_add', sentDetails: null, sentAt: null })
    .where(
      and(
        eq(audienceMembers.targetId, targetId),
        inArray(state, ['sent', 'pending_add', 'pending_replace']),
      ),
    );
}
