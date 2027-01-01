import { createPeopleChooser } from '@swift-wing/connections';
import {
  findDefaultLimits,
  findEmailColumn,
  findListKind,
  hasAudience,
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
  Estimate,
  EstimateInput,
  LeftOutGroup,
  LeftOutReason,
  NobodyReason,
} from '@swift-wing/shared';
import { HttpError } from '../http-error.ts';
import { noList } from '../leads/list-request.ts';
import { noAudience } from './change-audiences.ts';

type Options = { database: Database; isEnrichmentAvailable: () => Promise<boolean> };
type Request = EstimateInput & { workspaceId: string };

const leadsAtOnce = 10_000;
const enoughResults = 300;

async function readLeads(database: Database, request: Request): Promise<AudienceLead[]> {
  const { workspaceId, listId: sheetId, audienceId } = request;
  const leads: AudienceLead[] = [];
  let after: string | null = null;
  do {
    const page: Awaited<ReturnType<typeof readAudienceLeads>> = await readAudienceLeads(database, {
      workspaceId,
      sheetId,
      after,
      limit: leadsAtOnce,
      ...(audienceId === undefined ? {} : { audienceId }),
    });
    leads.push(...page.leads);
    after = page.next;
  } while (after !== null);
  return leads;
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
  const { workspaceId, listId: sheetId, match } = request;
  const list = await findListKind(database, { workspaceId, sheetId });
  if (list === undefined) {
    throw new HttpError(404, noList);
  }
  await requireAudience(database, request);
  const [leads, storedCountries, estimateMatches] = await Promise.all([
    readLeads(database, request),
    readCompanyCountries(database, workspaceId),
    readRates(database, workspaceId),
  ]);
  const companyCountries = storedCountries ?? request.companyCountries ?? [];
  const { counts, choose } = createPeopleChooser(leads);
  const { reachable, ...shownCounts } = counts;
  const platforms = request.platforms.map((platform) => {
    const { people, leftOut } = choose({
      platform,
      match,
      companyCountries,
      confirmed: 'assumed',
    });
    const upTo = people.length;
    const nobodyBecause = upTo > 0 ? null : explainNobody(platform, match, leftOut);
    return { platform, upTo, about: estimateMatches(platform, upTo), nobodyBecause, leftOut };
  });
  const withoutEmail = list.isLive ? 0 : reachable - counts.withEmail;
  return {
    leadCount: leads.length,
    ...shownCounts,
    platforms,
    findEmails: await describeSearch(options, request, withoutEmail),
  };
}
