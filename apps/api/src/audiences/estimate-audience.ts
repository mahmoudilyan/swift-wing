import { createPeopleChooser } from '@swift-wing/connections';
import {
  findDefaultLimits,
  findEmailColumn,
  findListKind,
  hasAudience,
  listNewestTicks,
  mostForOneLead,
  readAudienceLeads,
  readCompanyCountries,
  sumMatches,
} from '@swift-wing/database';
import type { AudienceLead, Database } from '@swift-wing/database';
import { roundCreditsUp, roundToTwoDigits } from '@swift-wing/shared';
import type {
  AdPlatform,
  AudienceMatch,
  Confirmed,
  Estimate,
  EstimateInput,
  LeftOutGroup,
  LeftOutReason,
  NobodyReason,
} from '@swift-wing/shared';
import { HttpError } from '../http-error.ts';
import { noList } from '../leads/list-request.ts';
import { noAudience } from './change-audiences.ts';
import { describeNeeds } from './describe-needs.ts';

type Options = { database: Database; isEnrichmentAvailable: () => Promise<boolean> };
type Request = EstimateInput & { workspaceId: string };

const leadsAtOnce = 10_000;
const enoughResults = 300;

function readLeads(database: Database, request: Request): Promise<AudienceLead[]> {
  const { workspaceId, listId: sheetId, audienceId } = request;
  return readAudienceLeads(database, {
    workspaceId,
    sheetId,
    limit: leadsAtOnce,
    ...(audienceId === undefined ? {} : { audienceId }),
  });
}

function findMissingDetail(platform: AdPlatform, match: AudienceMatch): NobodyReason {
  if (platform === 'linkedin') {
    return match.name && !match.email ? 'no_names' : 'no_emails';
  }
  if (match.phone) {
    return match.email ? 'no_emails_or_phones' : 'no_phones';
  }
  return match.email ? 'no_emails' : 'no_emails_or_phones';
}

const reasonsWithoutDetails: readonly LeftOutReason[] = [
  'do_not_contact',
  'found_details',
  'no_details',
  'same_person',
];

function explainNobody(
  platform: AdPlatform,
  match: AudienceMatch,
  leftOut: readonly LeftOutGroup[],
): NobodyReason | null {
  const reasons = new Set(leftOut.map(({ reason }) => reason));
  if ([...reasons].some((reason) => !reasonsWithoutDetails.includes(reason))) {
    return null;
  }
  return reasons.has('found_details') ? 'found_details' : findMissingDetail(platform, match);
}

async function requireListKind(database: Database, { listId: sheetId, workspaceId }: Request) {
  const list = sheetId === null ? null : await findListKind(database, { workspaceId, sheetId });
  if (list === undefined) {
    throw new HttpError(404, noList);
  }
  return list;
}

function listTicks(database: Database, { audienceId, workspaceId }: Request) {
  return audienceId === undefined ? [] : listNewestTicks(database, { workspaceId, audienceId });
}

async function requireAudience(database: Database, { audienceId, workspaceId }: Request) {
  if (audienceId !== undefined && !(await hasAudience(database, { workspaceId, audienceId }))) {
    throw new HttpError(404, noAudience);
  }
}

async function readRates(database: Database, workspaceId: string) {
  const sums = await sumMatches(database, workspaceId);
  return (platform: EstimateInput['platforms'][number], upTo: number) => {
    const earlier = sums.get(platform);
    if (earlier === undefined || earlier.usable < enoughResults || upTo === 0) {
      return null;
    }
    return Math.min(upTo, roundToTwoDigits(Math.round((upTo * earlier.matched) / earlier.usable)));
  };
}

async function describeSearch(
  { database, isEnrichmentAvailable }: Options,
  { workspaceId, listId }: Request,
  leadCount: number,
): Promise<Estimate['findEmails']> {
  if (leadCount === 0 || !(await isEnrichmentAvailable())) {
    return null;
  }
  const [{ leadMicros }, columnId] = await Promise.all([
    findDefaultLimits(database, workspaceId),
    findEmailColumn(database, listId),
  ]);
  const maxCreditsEach = roundCreditsUp(mostForOneLead('work_email', leadMicros));
  return { leadCount, maxCreditsEach, columnId };
}

export async function estimateAudience(options: Options, request: Request): Promise<Estimate> {
  const { database } = options;
  const { workspaceId, match } = request;
  const list = await requireListKind(database, request);
  await requireAudience(database, request);
  const [leads, storedCountries, estimateMatches, newest] = await Promise.all([
    readLeads(database, request),
    readCompanyCountries(database, workspaceId),
    readRates(database, workspaceId),
    listTicks(database, request),
  ]);
  const companyCountries = storedCountries ?? request.companyCountries ?? [];
  const { counts, decide } = createPeopleChooser(leads, (text) => text);
  const { reachable, ...shownCounts } = counts;
  const decided = request.platforms.map((platform) => ({
    platform,
    choose: decide({ platform, match, companyCountries }),
  }));
  const chooseFor = (confirmed: Confirmed) =>
    decided.map(({ choose, platform }) => ({ platform, ...choose(confirmed) }));
  const chosen = chooseFor('assumed');
  const needs = describeNeeds({ chosen, match, newest });
  const offered = new Set(needs.answers.map(({ how }) => how));
  const reached =
    needs.otherAnswers === 0 ? chosen : chooseFor({ answers: offered, hasUsNotice: true });
  const platforms = reached.map(({ leftOut, people, platform }) => {
    const upTo = people.length;
    const nobodyBecause = upTo > 0 ? null : explainNobody(platform, match, leftOut);
    return { platform, upTo, about: estimateMatches(platform, upTo), nobodyBecause, leftOut };
  });
  const withoutEmail = list?.isLive === false ? reachable - counts.withEmail : 0;
  return {
    leadCount: leads.length,
    ...shownCounts,
    platforms,
    needs,
    findEmails: await describeSearch(options, request, withoutEmail),
  };
}
