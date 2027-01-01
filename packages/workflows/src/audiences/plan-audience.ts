import { choosePeople, describeEveryWay } from '@swift-wing/connections';
import {
  listDoNotContactEmails,
  planMembers,
  planOptOuts,
  readAudienceLeads,
  readClock,
  readCompanyCountries,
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

const startSchema = z.object({
  listReadAt: z.string(),
  optOutMark: z.string(),
});
type PlanStart = z.output<typeof startSchema>;

async function startPlan({ database }: AudienceTools, target: OpenTarget): Promise<PlanStart> {
  const earlier = startSchema.safeParse(activityInfo().heartbeatDetails);
  if (earlier.success) {
    return earlier.data;
  }
  const listReadAt = await readClock(database);
  return {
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

async function readEveryLead(
  { database }: AudienceTools,
  { audience, workspaceId }: OpenTarget,
  { onPage, includesDeleted = false }: { onPage: () => void; includesDeleted?: boolean },
) {
  const leads: AudienceLead[] = [];
  let after: string | null = null;
  do {
    const page: Awaited<ReturnType<typeof readAudienceLeads>> = await readAudienceLeads(database, {
      workspaceId,
      audienceId: audience.id,
      sheetId: audience.sheetId,
      after,
      limit: pageSize,
      includesDeleted,
    });
    leads.push(...page.leads);
    after = page.next;
    onPage();
  } while (after !== null);
  return leads;
}

async function chooseMembers(tools: AudienceTools, target: OpenTarget, onPage: () => void) {
  const { matchesName, matchesEmail, matchesPhone } = target.audience;
  const leads = await readEveryLead(tools, target, { onPage });
  const { people, leadCount, leftOut } = choosePeople(leads, {
    platform: target.platform,
    match: { name: matchesName, email: matchesEmail, phone: matchesPhone },
    companyCountries: (await readCompanyCountries(tools.database, target.workspaceId)) ?? [],
    confirmed: 'assumed',
  });
  const withoutDetailsCount = leftOut
    .filter(({ reason }) => reason !== 'do_not_contact' && reason !== 'same_person')
    .reduce((total, { count }) => total + count, 0);
  return { people, leadCount, withoutDetailsCount };
}

export function createPlanAudienceSync(
  tools: AudienceTools,
): AudienceActivities['planAudienceSync'] {
  return async ({ targetId, syncId, planId }) => {
    const target = await findOpenTarget(tools, targetId);
    if (target === undefined || !isAwake(target)) {
      return { status: 'stopped' };
    }
    const { access, database } = tools;
    const resendBefore = chooseResendTime(tools, target);
    const planStart = await startPlan(tools, target);
    const beat = () => {
      heartbeat(planStart);
    };
    beat();
    const { people, leadCount, withoutDetailsCount } = await chooseMembers(tools, target, beat);
    for (let start = 0; start < people.length; start += pageSize) {
      const page = people.slice(start, start + pageSize);
      const members = page.flatMap((details) => planMember(access, target, details));
      await planMembers(database, { targetId, planId, resendBefore, members });
      beat();
    }
    const isSaved = await savePlan(database, {
      targetId,
      syncId,
      planId,
      leadCount,
      withoutDetailsCount,
      listReadAt: new Date(planStart.listReadAt),
    });
    return isSaved
      ? { status: 'planned', optOutMark: planStart.optOutMark }
      : { status: 'stopped' };
  };
}

async function listOptedOutIdentifiers(tools: AudienceTools, target: OpenTarget) {
  const { access, database } = tools;
  const { adapter, platform, workspaceId } = target;
  const emails = await listDoNotContactEmails(database, workspaceId);
  const identifiers = new Set(emails.flatMap((email) => listEmailIdentifiers(adapter, email)));
  const onPage = () => {
    heartbeat();
  };
  const leads = await readEveryLead(tools, target, { onPage, includesDeleted: true });
  for (const lead of leads.filter(({ isOptedOut }) => isOptedOut)) {
    const details = describeEveryWay(lead, platform);
    const [member] = details === undefined ? [] : planMember(access, target, details);
    member?.identifiers.forEach((identifier) => identifiers.add(identifier));
  }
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
