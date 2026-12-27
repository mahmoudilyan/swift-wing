import type { Directory, Mailer, Member } from '@swift-wing/billing';
import {
  closeOldNotices,
  finishNotice,
  listNoticeReaders,
  listOpenNotices,
  markEmailSent,
} from '@swift-wing/database';
import type { OpenNotice } from '@swift-wing/database';
import type { AreaContext } from '../areas/area-activities.ts';
import { describeFailure } from '../client/log.ts';

export type Post = { appUrl: string; directory: Directory; mailer: Mailer };

const minuteMs = 60_000;
const dayMs = 24 * 60 * minuteMs;
const firstTriesMs = 10 * minuteMs;
const laterTriesMinutes = 15;
const budgetMs = 40_000;
const mostNotices = 200;

function isDue({ createdAt }: OpenNotice, at: Date) {
  return (
    at.getTime() - createdAt.getTime() < firstTriesMs ||
    Math.floor(at.getTime() / minuteMs) % laterTriesMinutes === 0
  );
}

function writeEmail({ path, subject, text }: OpenNotice, appUrl: string) {
  return {
    subject,
    text: `${text}\n\n${appUrl}${path}\n\nSwiftwing\nChange these emails: ${appUrl}/settings\n`,
  };
}

async function sendNotice(
  { database, log, now }: AreaContext,
  { appUrl, mailer }: Post,
  { members, notice }: { members: readonly Member[]; notice: OpenNotice },
) {
  const { id: noticeId, kind, workspaceId } = notice;
  const readers = new Set(
    await listNoticeReaders(database, {
      noticeId,
      workspaceId,
      kind,
      clerkUserIds: members.map(({ userId }) => userId),
    }),
  );
  let failedCount = 0;
  for (const { email, userId } of members.filter((member) => readers.has(member.userId))) {
    try {
      await mailer.send({ to: email, ...writeEmail(notice, appUrl) });
      await markEmailSent(database, { noticeId, clerkUserId: userId, at: now() });
    } catch (error) {
      failedCount += 1;
      log('warn', 'An email was not sent. It is tried again for a day', {
        noticeId,
        clerkUserId: userId,
        reason: describeFailure(error),
      });
    }
  }
  if (failedCount === 0) {
    await finishNotice(database, { noticeId, at: now() });
  }
}

export async function sendNotices(context: AreaContext, post: Post | null): Promise<void> {
  const { database, log, now } = context;
  const at = now();
  const createdSince = new Date(at.getTime() - dayMs);
  await closeOldNotices(database, { createdBefore: createdSince, at });
  if (post === null) {
    return;
  }
  const endsAt = Date.now() + budgetMs;
  const open = await listOpenNotices(database, { createdSince, limit: mostNotices });
  const members = new Map<string, Promise<Member[]>>();
  for (const notice of open.filter((candidate) => isDue(candidate, at))) {
    if (Date.now() > endsAt) {
      return;
    }
    const { clerkOrganizationId, id: noticeId } = notice;
    const listed =
      members.get(clerkOrganizationId) ?? post.directory.listMembers(clerkOrganizationId);
    members.set(clerkOrganizationId, listed);
    try {
      await sendNotice(context, post, { members: await listed, notice });
    } catch (error) {
      log('warn', 'A notice was not sent. It is tried again for a day', {
        noticeId,
        reason: describeFailure(error),
      });
    }
  }
}
