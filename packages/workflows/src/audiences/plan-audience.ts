import {
  choosePeople,
  countAsSent,
  describeEveryWay,
  findOptedOutLeads,
} from '@swift-wing/connections';
import type { MatchDetails } from '@swift-wing/connections';
import {
  listDoNotContactEmails,
  planMembers,
  planOptOuts,
  readAudienceLeads,
  readClock,
  readCompanyCountries,
  readConfirmed,
  readOptOutMark,
  savePlan,
  startPlan,
} from '@swift-wing/database';
import type { AudienceLead } from '@swift-wing/database';
import { heartbeat } from '@temporalio/activity';
import type { AudienceActivities } from './audience-activity-types.ts';
import { findOpenTarget, isAwake, mayAddPeople } from './audience-tools.ts';
import type { AudienceTools, OpenTarget } from './audience-tools.ts';
import { keepSentPeople } from './keep-people.ts';
import { listEmailIdentifiers, planMember } from './member-details.ts';

const pageSize = 2000;
const identifiersAtOnce = 5000;
const dayMs = 86_400_000;

const nobodyConfirmed = { answers: new Set<string>(), hasUsNotice: false };

function chooseResendTime({ access }: AudienceTools, { adapter }: OpenTarget) {
  const { resendAfterDays } = adapter.limits;
  return resendAfterDays === undefined
    ? null
    : new Date(access.now().getTime() - resendAfterDays * dayMs);
}

function readEveryLead(
  { database }: AudienceTools,
  { audience, workspaceId }: OpenTarget,
  options: { onPage: () => void; includesDeleted?: boolean },
): Promise<AudienceLead[]> {
  return readAudienceLeads(database, {
    workspaceId,
    audienceId: audience.id,
    sheetId: audience.sheetId,
    limit: pageSize,
    ...options,
  });
}

async function chooseMembers(tools: AudienceTools, target: OpenTarget, onPage: () => void) {
  const { database } = tools;
  const { matchesName, matchesEmail, matchesPhone } = target.audience;
  const [companyCountries, confirmed] = await Promise.all([
    readCompanyCountries(database, target.workspaceId),
    mayAddPeople(tools, target).then((mayAdd) =>
      mayAdd ? readConfirmed(database, target) : nobodyConfirmed,
    ),
  ]);
  return choosePeople(await readEveryLead(tools, target, { onPage }), {
    platform: target.platform,
    match: { name: matchesName, email: matchesEmail, phone: matchesPhone },
    companyCountries: companyCountries ?? [],
    confirmed,
  });
}

async function planPeople(
  tools: AudienceTools,
  target: OpenTarget,
  { planId, people }: { planId: string; people: readonly MatchDetails[] },
) {
  const resendBefore = chooseResendTime(tools, target);
  for (let start = 0; start < people.length; start += pageSize) {
    const page = people.slice(start, start + pageSize);
    const members = page.flatMap((details) => planMember(tools.access, target, details));
    await planMembers(tools.database, { targetId: target.id, planId, resendBefore, members });
    heartbeat();
  }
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
    const onPage = () => {
      heartbeat();
    };
    await startPlan(database, { targetId, planId });
    const listReadAt = await readClock(database);
    const optOutMark = await readOptOutMark(database, target.workspaceId);
    onPage();
    const { people, unconfirmed, leadCount, leftOut } = await chooseMembers(tools, target, onPage);
    await planPeople(tools, target, { planId, people });
    const kept = await keepSentPeople(tools, target, { planId, people: unconfirmed, onPage });
    const isSaved = await savePlan(database, {
      targetId,
      syncId,
      planId,
      leadCount,
      listReadAt,
      leftOut: countAsSent(leftOut, kept),
    });
    return isSaved ? { status: 'planned', optOutMark } : { status: 'stopped' };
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
  for (const lead of findOptedOutLeads(leads)) {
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
