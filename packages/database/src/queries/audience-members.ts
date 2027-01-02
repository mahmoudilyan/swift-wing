import { and, asc, eq, gt, inArray, isNotNull, isNull, ne, notInArray, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { audienceMembers, audienceSyncs, audienceTargets } from '../schema/index.ts';
import { isOneOf } from './id-lists.ts';

type SyncReference = { targetId: string; syncId: string };
type PlanReference = { targetId: string; syncId: string | null; planId: string };

export type PlannedMember = {
  memberKey: string;
  identifiers: readonly string[];
  details: string;
  detailsHash: string;
  consentHash: string | null;
};

export type KeptMember = { id: string; detailsHash: string | null; consentHash: string | null };

export type BatchMember = {
  id: string;
  details: string | null;
  sentDetails: string | null;
  identifiers: string[];
};

const { state, details, detailsHash, sentDetails, sentAt, seenIn, identifiers, refusedIn } =
  audienceMembers;
const batchFields = { id: audienceMembers.id, details, sentDetails, identifiers };

export type AddedMember = BatchMember & { wasTried: boolean };

export async function startPlan(
  database: Pick<Database, 'update'>,
  { targetId, syncId }: SyncReference,
): Promise<string | undefined> {
  const [started] = await database
    .update(audienceSyncs)
    .set({ planId: sql`uuidv7()` })
    .where(
      and(
        eq(audienceSyncs.id, syncId),
        eq(audienceSyncs.targetId, targetId),
        eq(audienceSyncs.status, 'running'),
      ),
    )
    .returning({ planId: audienceSyncs.planId });
  return started?.planId ?? undefined;
}

export function whilePlanning(
  database: Pick<Database, 'transaction'>,
  reference: PlanReference,
  change: (transaction: Transaction) => Promise<unknown>,
): Promise<boolean> {
  return database.transaction(async (transaction) => {
    if ((await lockSync(transaction, reference)) === undefined) {
      return false;
    }
    await change(transaction);
    return true;
  });
}

const consentMark = sql.raw("':'");
const plannedHash = sql`concat_ws(${consentMark}, planned."detailsHash", planned."consentHash")`;
const canBeAddedOver = sql`(
  split_part(${detailsHash}, ${consentMark}, 1) = split_part(excluded.details_hash, ${consentMark}, 1)
  and (split_part(excluded.details_hash, ${consentMark}, 2) <> ''
    or split_part(${detailsHash}, ${consentMark}, 2) = '')
)`;

function markForSending(personHash: SQL, consentHash: SQL) {
  return sql`concat(${personHash}, ${consentMark}, ${consentHash}, ${consentMark}, 'again')`;
}

function chooseState(resendBefore: Date | null) {
  const isSame = sql`${detailsHash} is not distinct from excluded.details_hash`;
  const isOld = sql`coalesce(${sentAt} < ${resendBefore?.toISOString() ?? null}::timestamptz, false)`;
  return sql`(case
    when ${state} = 'sent' and ${isSame} and not ${isOld} then 'sent'
    when ${state} = 'sent' and ${isSame} then 'pending_add'
    when ${state} = 'refused' and ${isSame} then 'refused'
    when ${state} = 'pending_replace' then 'pending_replace'
    when ${isSame} or ${canBeAddedOver} or ${sentDetails} is null then 'pending_add'
    else 'pending_replace'
  end)::audience_member_state`;
}

function chooseDetails() {
  return sql`case
    when ${detailsHash} = excluded.details_hash
      and split_part(${details}, '.', 2) = split_part(excluded.details, '.', 2)
    then ${details} else excluded.details end`;
}

type PlannedPage = PlanReference & {
  members: readonly PlannedMember[];
  resendBefore: Date | null;
};

async function insertPage(
  transaction: Transaction,
  { targetId, planId, members, resendBefore }: PlannedPage,
) {
  const unique = [...new Map(members.toReversed().map((member) => [member.memberKey, member]))];
  if (unique.length === 0) {
    return;
  }
  const planned = sql`jsonb_to_recordset(${JSON.stringify(unique.map(([, member]) => member))}::jsonb)
    as planned("memberKey" text, "identifiers" text[], "details" text, "detailsHash" text, "consentHash" text)`;
  await transaction
    .insert(audienceMembers)
    .select(
      sql`select uuidv7(), ${targetId}::uuid, planned."memberKey", planned."identifiers",
        'pending_add'::audience_member_state, planned."details", ${plannedHash},
        null::text, ${planId}::uuid, null::timestamptz, null::uuid from ${planned}`,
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

export function planMembers(
  database: Pick<Database, 'transaction'>,
  page: PlannedPage,
): Promise<boolean> {
  return whilePlanning(database, page, (transaction) => insertPage(transaction, page));
}

const wasSent = and(isNotNull(sentAt), isNotNull(sentDetails));

export function listSentMembers(
  database: Pick<Database, 'select'>,
  {
    targetId,
    syncId,
    planId,
    after,
    limit,
  }: PlanReference & { after: string | null; limit: number },
): Promise<BatchMember[]> {
  return database
    .select(batchFields)
    .from(audienceMembers)
    .where(
      and(
        eq(audienceMembers.targetId, targetId),
        ne(seenIn, planId),
        syncId === null ? isNotNull(sentDetails) : wasSent,
        after === null ? undefined : gt(audienceMembers.id, after),
      ),
    )
    .orderBy(asc(audienceMembers.id))
    .limit(limit);
}

export function keepMembers(
  database: Pick<Database, 'transaction'>,
  { members, ...plan }: PlanReference & { members: readonly KeptMember[] },
): Promise<boolean> {
  const kept = sql`jsonb_to_recordset(${JSON.stringify(members)}::jsonb)
    as kept("id" uuid, "detailsHash" text, "consentHash" text)`;
  const sentHash = markForSending(sql`kept."detailsHash"`, sql`kept."consentHash"`);
  return whilePlanning(database, plan, (transaction) =>
    transaction
      .update(audienceMembers)
      .set({
        state: sql`(case when ${state} = 'refused' then 'refused'
          when ${sentAt} is null then 'pending_add' else 'sent' end)::audience_member_state`,
        details: null,
        detailsHash: sql`case when ${state} in ('sent', 'refused') then ${detailsHash} else ${sentHash} end`,
        seenIn: plan.planId,
      })
      .from(kept)
      .where(
        and(
          eq(audienceMembers.targetId, plan.targetId),
          eq(audienceMembers.id, sql`kept."id"`),
          isNotNull(sentDetails),
        ),
      ),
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

export async function removeUnseenMembers(
  transaction: Transaction,
  { targetId, planId }: Omit<PlanReference, 'syncId'>,
): Promise<void> {
  const isUnseen = and(eq(audienceMembers.targetId, targetId), ne(seenIn, planId));
  await transaction.delete(audienceMembers).where(and(isUnseen, isNull(sentDetails)));
  await transaction.update(audienceMembers).set(removing).where(isUnseen);
}

export async function countPlannedMembers(
  transaction: Transaction,
  { targetId, planId }: Omit<PlanReference, 'syncId'>,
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

function wasNotRefusedIn(roundId: string) {
  return or(isNull(refusedIn), ne(refusedIn, roundId));
}

export function listMembersToRemove(
  database: Pick<Database, 'select'>,
  {
    targetId,
    limit,
    ...round
  }: { targetId: string; limit: number } & ({ syncId: string } | { removalPlanId: string }),
): Promise<BatchMember[]> {
  return database
    .select(batchFields)
    .from(audienceMembers)
    .where(
      and(
        eq(audienceMembers.targetId, targetId),
        'removalPlanId' in round
          ? and(eq(state, 'pending_remove'), wasNotRefusedIn(round.removalPlanId))
          : and(
              inArray(state, ['pending_remove', 'pending_replace']),
              wasNotRefusedIn(round.syncId),
            ),
      ),
    )
    .orderBy(asc(audienceMembers.id))
    .limit(limit);
}

export async function startAddingMembers(
  database: Database,
  { targetId, syncId, limit }: SyncReference & { limit: number },
): Promise<AddedMember[]> {
  return database.transaction(async (transaction) => {
    if (!(await lockSync(transaction, { targetId, syncId }))) {
      return [];
    }
    const next = await transaction
      .select({ id: audienceMembers.id, wasTried: isNotNull(sentDetails).mapWith(Boolean) })
      .from(audienceMembers)
      .where(
        and(eq(audienceMembers.targetId, targetId), eq(state, 'pending_add'), isNotNull(details)),
      )
      .orderBy(asc(audienceMembers.id))
      .limit(limit);
    const ids = next.map(({ id }) => id);
    const tried = new Set(next.flatMap(({ id, wasTried }) => (wasTried ? [id] : [])));
    const members = await transaction
      .update(audienceMembers)
      .set({ sentDetails: sql`${details}` })
      .where(isOneOf(audienceMembers.id, ids))
      .returning(batchFields);
    return members.map((member) => ({ ...member, wasTried: tried.has(member.id) }));
  });
}

export async function forgetFirstTries(
  database: Database,
  {
    targetId,
    syncId,
    members,
  }: SyncReference & { members: readonly Pick<AddedMember, 'id' | 'wasTried'>[] },
): Promise<void> {
  const ids = members.flatMap(({ id, wasTried }) => (wasTried ? [] : [id]));
  await database.transaction(async (transaction) => {
    if (await lockSync(transaction, { targetId, syncId })) {
      await transaction
        .update(audienceMembers)
        .set({ sentDetails: null })
        .where(
          and(
            eq(audienceMembers.targetId, targetId),
            isOneOf(audienceMembers.id, ids),
            eq(state, 'pending_add'),
            isNull(sentAt),
          ),
        );
    }
  });
}

export function listStayingMembers(
  database: Pick<Database, 'select'>,
  { targetId, identifiers: wanted }: { targetId: string; identifiers: readonly string[] },
): Promise<BatchMember[]> {
  return database
    .select(batchFields)
    .from(audienceMembers)
    .where(
      and(
        eq(audienceMembers.targetId, targetId),
        notInArray(state, ['pending_remove', 'pending_replace']),
        isNotNull(sentDetails),
        sql`${identifiers} && ${sql.param([...wanted])}::text[]`,
      ),
    );
}

async function lockSync(
  transaction: Transaction,
  { targetId, syncId, planId }: { targetId: string; syncId: string | null; planId?: string },
) {
  const [target] = await transaction
    .select({
      externalAudienceId: audienceTargets.externalAudienceId,
      removalPlanId: audienceTargets.removalPlanId,
    })
    .from(audienceTargets)
    .where(eq(audienceTargets.id, targetId))
    .for('no key update');
  if (syncId === null) {
    return planId === undefined || target?.removalPlanId === planId ? target : undefined;
  }
  const [sync] = await transaction
    .select({ id: audienceSyncs.id })
    .from(audienceSyncs)
    .where(
      and(
        eq(audienceSyncs.id, syncId),
        eq(audienceSyncs.targetId, targetId),
        eq(audienceSyncs.status, 'running'),
        planId === undefined ? undefined : eq(audienceSyncs.planId, planId),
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
  counts: { added?: number; removed?: number; refused?: number; notRemoved?: number },
) {
  const { added = 0, removed = 0, refused = 0, notRemoved = 0 } = counts;
  await transaction
    .update(audienceTargets)
    .set({ waitingSince: at })
    .where(eq(audienceTargets.id, targetId));
  if (syncId === null) {
    return;
  }
  await transaction
    .update(audienceSyncs)
    .set({
      addedCount: sql`${audienceSyncs.addedCount} + ${added}`,
      removedCount: sql`${audienceSyncs.removedCount} + ${removed}`,
      refusedCount: sql`${audienceSyncs.refusedCount} + ${refused}`,
      notRemovedCount: sql`${audienceSyncs.notRemovedCount} + ${notRemoved}`,
      ...(requestId === undefined
        ? {}
        : {
            externalRequestIds: sql`array_append(${audienceSyncs.externalRequestIds}, ${requestId})`,
          }),
    })
    .where(eq(audienceSyncs.id, syncId));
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

const sentAgain = markForSending(
  sql`split_part(${detailsHash}, ${consentMark}, 1)`,
  sql`split_part(${detailsHash}, ${consentMark}, 2)`,
);

function areInBatch({ targetId, memberIds }: SentBatch) {
  return and(eq(audienceMembers.targetId, targetId), isOneOf(audienceMembers.id, memberIds));
}

export function saveRemovedMembers(
  database: Database,
  {
    refusedMemberIds,
    roundId,
    ...sent
  }: SentBatch & { refusedMemberIds: readonly string[]; roundId: string },
): Promise<boolean> {
  const refused = new Set(refusedMemberIds);
  const batch = { ...sent, memberIds: sent.memberIds.filter((id) => !refused.has(id)) };
  return saveBatch(database, batch, async (transaction) => {
    const notRemoved = await transaction
      .update(audienceMembers)
      .set({ refusedIn: roundId })
      .where(
        and(
          areInBatch({ ...batch, memberIds: refusedMemberIds }),
          inArray(state, ['pending_remove', 'pending_replace']),
          wasNotRefusedIn(roundId),
        ),
      )
      .returning({ id: audienceMembers.id });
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
        detailsHash: sql`case when ${details} is not null then ${detailsHash}
          when ${detailsHash} is not null then ${sentAgain} end`,
      })
      .where(
        and(
          eq(audienceMembers.targetId, batch.targetId),
          eq(state, 'sent'),
          sql`${identifiers} && ${sql.param(shared)}::text[]`,
        ),
      );
    return {
      removed: gone.filter((member) => member.sentAt !== null).length,
      notRemoved: notRemoved.length,
    };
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
