import { and, asc, eq, gte, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import {
  creditMonths,
  emailChoices,
  noticeEmails,
  notices,
  workspaces,
  workspaceUsage,
} from '../schema/index.ts';
import type { noticeKind } from '../schema/index.ts';
import { findCredits } from './credits.ts';
import { defaultEmailChoices } from './settings.ts';
import { usageMonth } from './usage.ts';

export type NoticeKind = (typeof noticeKind.enumValues)[number];

export type NewNotice = {
  workspaceId: string;
  kind: NoticeKind;
  key: string;
  subject: string;
  text: string;
  path: `/${string}`;
};

export async function recordNotice(
  database: Pick<Database, 'insert'>,
  notice: NewNotice,
): Promise<boolean> {
  const { rowCount } = await database
    .insert(notices)
    .values(notice)
    .onConflictDoNothing({ target: [notices.workspaceId, notices.key] });
  return rowCount === 1;
}

const choiceOf = {
  run_finished: 'runFinished',
  run_paused: 'runPaused',
  failure: 'failure',
  low_credits: 'lowCredits',
  first_visit: 'firstVisit',
} as const satisfies Record<NoticeKind, keyof typeof defaultEmailChoices>;

export async function listOpenNotices(
  database: Pick<Database, 'select'>,
  { createdSince, limit }: { createdSince: Date; limit: number },
) {
  const found = await database
    .select({
      id: notices.id,
      workspaceId: notices.workspaceId,
      clerkOrganizationId: workspaces.clerkOrganizationId,
      kind: notices.kind,
      subject: notices.subject,
      text: notices.text,
      path: notices.path,
      createdAt: notices.createdAt,
    })
    .from(notices)
    .innerJoin(workspaces, eq(workspaces.id, notices.workspaceId))
    .where(
      and(
        isNull(notices.finishedAt),
        gte(notices.createdAt, createdSince),
        isNull(workspaces.deletedAt),
        isNotNull(workspaces.clerkOrganizationId),
      ),
    )
    .orderBy(asc(notices.createdAt), asc(notices.id))
    .limit(limit);
  return found.flatMap(({ clerkOrganizationId, ...notice }) =>
    clerkOrganizationId === null ? [] : [{ ...notice, clerkOrganizationId }],
  );
}

export type OpenNotice = Awaited<ReturnType<typeof listOpenNotices>>[number];

export async function listNoticeReaders(
  database: Pick<Database, 'select'>,
  {
    noticeId,
    workspaceId,
    kind,
    clerkUserIds,
  }: { noticeId: string; workspaceId: string; kind: NoticeKind; clerkUserIds: readonly string[] },
): Promise<string[]> {
  if (clerkUserIds.length === 0) {
    return [];
  }
  const [choices, sent] = await Promise.all([
    database
      .select()
      .from(emailChoices)
      .where(
        and(
          eq(emailChoices.workspaceId, workspaceId),
          inArray(emailChoices.clerkUserId, [...clerkUserIds]),
        ),
      ),
    database
      .select({ clerkUserId: noticeEmails.clerkUserId })
      .from(noticeEmails)
      .where(and(eq(noticeEmails.noticeId, noticeId), isNotNull(noticeEmails.sentAt))),
  ]);
  const choice = choiceOf[kind];
  const wants = new Map(choices.map((row) => [row.clerkUserId, row[choice]]));
  const done = new Set(sent.map(({ clerkUserId }) => clerkUserId));
  return clerkUserIds.filter(
    (userId) => !done.has(userId) && (wants.get(userId) ?? defaultEmailChoices[choice]),
  );
}

export async function markEmailSent(
  database: Pick<Database, 'insert'>,
  { noticeId, clerkUserId, at }: { noticeId: string; clerkUserId: string; at: Date },
): Promise<void> {
  await database
    .insert(noticeEmails)
    .values({ noticeId, clerkUserId, sentAt: at })
    .onConflictDoNothing();
}

export async function finishNotice(
  database: Pick<Database, 'update'>,
  { noticeId, at }: { noticeId: string; at: Date },
): Promise<void> {
  await database.update(notices).set({ finishedAt: at }).where(eq(notices.id, noticeId));
}

export async function closeOldNotices(
  database: Pick<Database, 'update'>,
  { createdBefore, at }: { createdBefore: Date; at: Date },
): Promise<void> {
  await database
    .update(notices)
    .set({ finishedAt: at })
    .where(and(isNull(notices.finishedAt), lt(notices.createdAt, createdBefore)));
}

export async function listLowCredits(
  database: Pick<Database, 'select'>,
  { at, belowMicros }: { at: Date; belowMicros: number },
) {
  const month = usageMonth(at);
  const candidates = await database
    .select({ workspaceId: workspaces.id })
    .from(workspaces)
    .innerJoin(
      workspaceUsage,
      and(eq(workspaceUsage.workspaceId, workspaces.id), eq(workspaceUsage.month, month)),
    )
    .leftJoin(
      creditMonths,
      and(eq(creditMonths.workspaceId, workspaces.id), eq(creditMonths.month, month)),
    )
    .where(
      and(
        isNull(workspaces.deletedAt),
        isNotNull(workspaces.monthlyAllowanceMicros),
        sql`${workspaceUsage.spentMicros} > 0`,
        sql`${workspaceUsage.spentMicros} + ${belowMicros} > coalesce(${creditMonths.monthlyMicros}, 0)`,
      ),
    );
  const low = [];
  for (const { workspaceId } of candidates) {
    const credits = await findCredits(database, { workspaceId, month });
    const allowanceMicros = credits?.allowanceMicros ?? 0;
    const leftMicros = allowanceMicros - (credits?.spentMicros ?? 0);
    if (allowanceMicros > belowMicros && leftMicros < belowMicros) {
      low.push({ workspaceId, month, allowanceMicros, leftMicros });
    }
  }
  return low;
}
