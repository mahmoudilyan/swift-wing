import { countAsSent, createPeopleChooser } from '@swift-wing/connections';
import type { MatchDetails } from '@swift-wing/connections';
import {
  listAudiencePlatforms,
  listNewestTicks,
  planMembers,
  readAudienceLeads,
  readClock,
  readCompanyCountries,
  readGivenTicksOf,
  savePlan,
  saveRemovalPlan,
  startPlan,
  startRemovalPlan,
} from '@swift-wing/database';
import type { AudienceLead, TargetRecord } from '@swift-wing/database';
import { canConfirmAnswer, mostAnswers, offerAnswers } from '@swift-wing/shared';
import type { AdPlatform, Confirmed } from '@swift-wing/shared';
import { cancellationSignal, heartbeat } from '@temporalio/activity';
import type { AudienceActivities, Reference } from './audience-activity-types.ts';
import {
  findOpenTarget,
  findPlannedTarget,
  isAwake,
  mayAddPeople,
  readPlanMark,
} from './audience-tools.ts';
import type { AudienceTools, OpenTarget } from './audience-tools.ts';
import { countTickNeeds } from './count-tick-needs.ts';
import { keepSentPeople } from './keep-people.ts';
import { planMember } from './member-details.ts';

const pageSize = 2000;
const dayMs = 86_400_000;
const deletedListMs = 30 * dayMs;

function reportPage() {
  heartbeat();
  cancellationSignal().throwIfAborted();
}

const nobodyConfirmed: Confirmed = { answers: new Set<string>(), hasUsNotice: false };

function chooseResendTime({ access }: AudienceTools, { adapter }: OpenTarget) {
  const { resendAfterDays } = adapter.limits;
  return resendAfterDays === undefined
    ? null
    : new Date(access.now().getTime() - resendAfterDays * dayMs);
}

async function chooseMembers(
  { database }: AudienceTools,
  { audience, platform, workspaceId }: TargetRecord,
  { confirmed, sheetId }: { confirmed: Confirmed; sheetId: string | null },
) {
  const companyCountries = await readCompanyCountries(database, workspaceId);
  const leads = await readAudienceLeads(database, {
    workspaceId,
    audienceId: audience.id,
    sheetId,
    limit: pageSize,
    onPage: reportPage,
  });
  const { decide } = createPeopleChooser(leads);
  const conditions = {
    match: {
      name: audience.matchesName,
      email: audience.matchesEmail,
      phone: audience.matchesPhone,
    },
    companyCountries: companyCountries ?? [],
  };
  return {
    ...decide({ ...conditions, platform }).choose(confirmed),
    answers: new Set(leads.flatMap(({ agreement }: AudienceLead) => agreement?.how ?? [])),
    listGoing: (other: AdPlatform) =>
      decide({ ...conditions, platform: other }).choose('assumed').going,
  };
}

async function findOfferedAnswers(
  { database }: AudienceTools,
  { audience, workspaceId }: TargetRecord,
  { answers, listGoing, unconfirmed }: Awaited<ReturnType<typeof chooseMembers>>,
): Promise<ReadonlySet<string>> {
  if (unconfirmed.length === 0 || answers.size <= mostAnswers) {
    return new Set([...answers].filter(canConfirmAnswer));
  }
  const [platforms, newest] = await Promise.all([
    listAudiencePlatforms(database, audience.id),
    listNewestTicks(database, { workspaceId, audienceId: audience.id }),
  ]);
  const going = platforms.flatMap((platform) => {
    reportPage();
    return listGoing(platform);
  });
  const confirmed = newest.find(({ kind }) => kind === 'agreement')?.answers;
  return new Set(offerAnswers(going, confirmed).map(({ how }) => how));
}

async function planPeople(
  tools: AudienceTools,
  target: OpenTarget,
  { people, ...plan }: Reference & { planId: string; people: readonly MatchDetails[] },
) {
  const resendBefore = chooseResendTime(tools, target);
  for (let start = 0; start < people.length; start += pageSize) {
    const page = people.slice(start, start + pageSize);
    const members = page.flatMap((details) => planMember(tools.access, target, details));
    if (!(await planMembers(tools.database, { ...plan, resendBefore, members }))) {
      return;
    }
    reportPage();
  }
}

export function createPlanAudienceSync(
  tools: AudienceTools,
): AudienceActivities['planAudienceSync'] {
  return async ({ targetId, syncId }) => {
    const target = await findOpenTarget(tools, targetId);
    if (target === undefined || !isAwake(target)) {
      return { status: 'stopped' };
    }
    const { access, database } = tools;
    const planId = await startPlan(database, { targetId, syncId });
    if (planId === undefined) {
      return { status: 'stopped' };
    }
    const reference = { targetId, syncId, planId };
    const listReadAt = await readClock(database);
    const mark = await readPlanMark(tools, target);
    reportPage();
    const given = await readGivenTicksOf(database, target);
    const chosen = await chooseMembers(tools, target, {
      confirmed: (await mayAddPeople(tools, target)) ? given : nobodyConfirmed,
      sheetId: target.audience.sheetId,
    });
    const { going, people, unconfirmed, leadCount, leftOut } = chosen;
    const offered = await findOfferedAnswers(tools, target, chosen);
    await planPeople(tools, target, { ...reference, people });
    const kept = await keepSentPeople(tools, target, {
      ...reference,
      people: unconfirmed,
      onPage: reportPage,
    });
    const isSaved = await savePlan(database, {
      ...reference,
      leadCount,
      listReadAt,
      leftOut: countAsSent(leftOut, kept),
      tickNeeds: countTickNeeds({ going, unconfirmed, kept, offered }, target.platform, given),
    });
    return isSaved
      ? { status: 'planned', plan: { mark, madeAt: access.now().toISOString() } }
      : { status: 'stopped' };
  };
}

function readChosenList({ access }: AudienceTools, { audience, listDeletedAt }: TargetRecord) {
  const isOver =
    listDeletedAt !== null && access.now().getTime() - listDeletedAt.getTime() >= deletedListMs;
  return isOver ? null : audience.sheetId;
}

export function createPlanRemovals(tools: AudienceTools): AudienceActivities['planRemovals'] {
  return async ({ targetId }) => {
    const { database } = tools;
    const target = await findPlannedTarget(tools, targetId);
    const planId = target && (await startRemovalPlan(database, targetId));
    if (target === undefined || planId === undefined) {
      return { status: 'stopped' };
    }
    const reference = { targetId, planId };
    const listReadAt = await readClock(database);
    reportPage();
    const { leadCount, unconfirmed } = await chooseMembers(tools, target, {
      confirmed: nobodyConfirmed,
      sheetId: readChosenList(tools, target),
    });
    await keepSentPeople(tools, target, {
      ...reference,
      syncId: null,
      people: unconfirmed,
      onPage: reportPage,
    });
    const isSaved = await saveRemovalPlan(database, { ...reference, leadCount, listReadAt });
    return isSaved ? { status: 'planned', planId } : { status: 'stopped' };
  };
}
