import { describeLead, matchingRules } from '@swift-wing/connections';
import {
  listDoNotContactEmails,
  planMembers,
  planOptOuts,
  readAudienceLeads,
  readClock,
  readOptOutMark,
  savePlan,
} from '@swift-wing/database';
import type { AudienceLead } from '@swift-wing/database';
import { activityInfo, heartbeat } from '@temporalio/activity';
import { z } from 'zod';
import type { AudienceActivities } from './audience-activity-types.ts';
import { findOpenTarget, isAwake } from './audience-tools.ts';
import type { AudienceTools, OpenTarget } from './audience-tools.ts';
import { listEmailIdentifiers, planMember } from './member-details.ts';

const pageSize = 2000;
const identifiersAtOnce = 5000;
const dayMs = 86_400_000;
const everyWay = { name: true, email: true, phone: true };

const progressSchema = z.object({
  after: z.string().nullable(),
  leadCount: z.number(),
  withoutDetailsCount: z.number(),
  listReadAt: z.string(),
  optOutMark: z.string(),
});
type Progress = z.output<typeof progressSchema>;

async function startPlan({ database }: AudienceTools, target: OpenTarget): Promise<Progress> {
  const earlier = progressSchema.safeParse(activityInfo().heartbeatDetails);
  if (earlier.success) {
    return earlier.data;
  }
  const listReadAt = await readClock(database);
  return {
    after: null,
    leadCount: 0,
    withoutDetailsCount: 0,
    listReadAt: listReadAt.toISOString(),
    optOutMark: await readOptOutMark(database, target.workspaceId),
  };
}

function chooseResendTime({ access }: AudienceTools, { adapter }: OpenTarget) {
  const { resendAfterDays } = adapter.limits;
  return resendAfterDays === undefined
    ? null
    : new Date(access.now().getTime() - resendAfterDays * dayMs);
}

function readPage({ database }: AudienceTools, target: OpenTarget, after: string | null) {
  const { audience, adapter, workspaceId } = target;
  return readAudienceLeads(database, {
    workspaceId,
    audienceId: audience.id,
    sheetId: audience.sheetId,
    after,
    limit: pageSize,
    findsOwnDetails: !adapter.limits.acceptsFoundDetails,
  });
}

function describePage(
  { access }: AudienceTools,
  target: OpenTarget,
  leads: readonly AudienceLead[],
) {
  const { matchesName, matchesEmail, matchesPhone } = target.audience;
  const ways = { name: matchesName, email: matchesEmail, phone: matchesPhone };
  const wanted = leads.filter(({ isOptedOut }) => !isOptedOut);
  const rules = matchingRules[target.platform];
  const usable = wanted.flatMap((lead) => describeLead(lead, rules, ways) ?? []);
  return {
    members: usable.flatMap((details) => planMember(access, target, details)),
    leadCount: wanted.length,
    withoutDetailsCount: wanted.length - usable.length,
  };
}

export function createPlanAudienceSync(
  tools: AudienceTools,
): AudienceActivities['planAudienceSync'] {
  return async ({ targetId, syncId, planId }) => {
    const target = await findOpenTarget(tools, targetId);
    if (target === undefined || !isAwake(target)) {
      return { status: 'stopped' };
    }
    const { database } = tools;
    const resendBefore = chooseResendTime(tools, target);
    let progress = await startPlan(tools, target);
    let hasMore = true;
    while (hasMore) {
      const { leads, next } = await readPage(tools, target, progress.after);
      const page = describePage(tools, target, leads);
      await planMembers(database, { targetId, planId, resendBefore, members: page.members });
      progress = {
        ...progress,
        after: next ?? progress.after,
        leadCount: progress.leadCount + page.leadCount,
        withoutDetailsCount: progress.withoutDetailsCount + page.withoutDetailsCount,
      };
      hasMore = next !== null;
      if (hasMore) {
        heartbeat(progress);
      }
    }
    const isSaved = await savePlan(database, {
      targetId,
      syncId,
      planId,
      leadCount: progress.leadCount,
      withoutDetailsCount: progress.withoutDetailsCount,
      listReadAt: new Date(progress.listReadAt),
    });
    return isSaved ? { status: 'planned', optOutMark: progress.optOutMark } : { status: 'stopped' };
  };
}

async function listOptedOutIdentifiers(tools: AudienceTools, target: OpenTarget) {
  const { database } = tools;
  const { adapter, audience, workspaceId } = target;
  const emails = await listDoNotContactEmails(database, workspaceId);
  const identifiers = new Set(emails.flatMap((email) => listEmailIdentifiers(adapter, email)));
  let after: string | null = null;
  do {
    const page: Awaited<ReturnType<typeof readAudienceLeads>> = await readAudienceLeads(database, {
      workspaceId,
      audienceId: audience.id,
      sheetId: audience.sheetId,
      after,
      limit: pageSize,
      findsOwnDetails: !adapter.limits.acceptsFoundDetails,
      includesDeleted: true,
    });
    for (const lead of page.leads.filter(({ isOptedOut }) => isOptedOut)) {
      const details = describeLead(lead, matchingRules[target.platform], everyWay);
      const [member] = details === undefined ? [] : planMember(tools.access, target, details);
      member?.identifiers.forEach((identifier) => identifiers.add(identifier));
    }
    after = page.next;
    heartbeat();
  } while (after !== null);
  return [...identifiers];
}

export function createPlanOptOutRemovals(
  tools: AudienceTools,
): AudienceActivities['planOptOutRemovals'] {
  return async ({ targetId, planId }) => {
    const { database } = tools;
    const listReadAt = await readClock(database);
    const target = await findOpenTarget(tools, targetId);
    if (target !== undefined) {
      const identifiers = await listOptedOutIdentifiers(tools, target);
      for (let start = 0; start < identifiers.length; start += identifiersAtOnce) {
        await planOptOuts(database, {
          targetId,
          planId,
          identifiers: identifiers.slice(start, start + identifiersAtOnce),
        });
      }
    }
    return { listReadAt: listReadAt.toISOString() };
  };
}
