import { createMatchCounter, matchingRules } from '@swift-wing/connections';
import type { MatchCounts } from '@swift-wing/connections';
import {
  findDefaultLimits,
  findEmailColumn,
  findListKind,
  mostForOneLead,
  readAudienceLeads,
  sumMatches,
} from '@swift-wing/database';
import type { Database } from '@swift-wing/database';
import { microsPerCredit, roundToTwoDigits } from '@swift-wing/shared';
import type { Estimate, EstimateInput } from '@swift-wing/shared';
import { HttpError } from '../http-error.ts';
import { noList } from '../leads/list-request.ts';

type Options = { database: Database; isEnrichmentAvailable: () => Promise<boolean> };
type Request = EstimateInput & { workspaceId: string };

const leadsAtOnce = 10_000;
const enoughResults = 300;

async function countMatches(database: Database, request: Request): Promise<MatchCounts> {
  const { workspaceId, listId: sheetId, platforms } = request;
  const counter = createMatchCounter(request);
  const findsOwnDetails = platforms.some((name) => !matchingRules[name].acceptsFoundDetails);
  let after: string | null = null;
  do {
    const page: Awaited<ReturnType<typeof readAudienceLeads>> = await readAudienceLeads(database, {
      workspaceId,
      sheetId,
      after,
      findsOwnDetails,
      limit: leadsAtOnce,
    });
    page.leads.forEach(counter.add);
    after = page.next;
  } while (after !== null);
  return counter.read();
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
  const maxCreditsEach = Math.ceil(mostForOneLead('work_email', leadMicros) / microsPerCredit);
  return { leadCount, maxCreditsEach, columnId };
}

export async function estimateAudience(options: Options, request: Request): Promise<Estimate> {
  const { database } = options;
  const { workspaceId, listId: sheetId } = request;
  const list = await findListKind(database, { workspaceId, sheetId });
  if (list === undefined) {
    throw new HttpError(404, noList);
  }
  const { platforms, ...counts } = await countMatches(database, request);
  const estimateMatches = await readRates(database, workspaceId);
  const withoutEmail = list.isLive ? 0 : counts.leadCount - counts.withEmail;
  return {
    ...counts,
    platforms: platforms.map(({ platform, usable, nobodyBecause }) => ({
      platform,
      upTo: usable,
      about: estimateMatches(platform, usable),
      nobodyBecause,
    })),
    findEmails: await describeSearch(options, request, withoutEmail),
  };
}
