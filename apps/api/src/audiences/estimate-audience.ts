import { createPeopleChooser } from '@swift-wing/connections';
import type { GoingPerson } from '@swift-wing/connections';
import {
  findListKind,
  hasAudience,
  listNewestTicks,
  readAudienceLeads,
  readCompanyCountries,
  sumMatches,
} from '@swift-wing/database';
import type { AudienceLead, Database } from '@swift-wing/database';
import {
  canBeConfirmed,
  findMissingTicks,
  listTickGaps,
  readGivenTicks,
  roundToTwoDigits,
  tickKinds,
} from '@swift-wing/shared';
import type {
  AdPlatform,
  AudienceMatch,
  Confirmed,
  Estimate,
  EstimateInput,
  GivenTicks,
  LeftOutGroup,
  LeftOutReason,
  NobodyReason,
  TickKind,
} from '@swift-wing/shared';
import { HttpError } from '../http-error.ts';
import { noList } from '../leads/list-request.ts';
import { noAudience } from './change-audiences.ts';
import { describeNeeds } from './describe-needs.ts';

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

async function requireList(database: Database, { listId: sheetId, workspaceId }: Request) {
  if (sheetId !== null && !(await findListKind(database, { workspaceId, sheetId }))) {
    throw new HttpError(404, noList);
  }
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

type PlatformFacts = {
  going: readonly GoingPerson[];
  given: GivenTicks;
  offered: ReadonlySet<string>;
  platform: AdPlatform;
};

function listAskedTicks({ given, going, offered, platform }: PlatformFacts) {
  const missing = new Set(
    going
      .filter((person) => canBeConfirmed(person, offered))
      .flatMap((person) => findMissingTicks(person, platform, given)),
  );
  return tickKinds.filter((kind) => missing.has(kind));
}

const nobodyConfirmed: Confirmed = { answers: new Set<string>(), hasUsNotice: false };

function confirmWithout(
  missing: readonly TickKind[],
  { given, offered }: PlatformFacts,
): Confirmed {
  return missing.includes('google_first_party')
    ? nobodyConfirmed
    : {
        answers: missing.includes('agreement') ? given.answers : offered,
        hasUsNotice: given.hasUsNotice || !missing.includes('us_notice'),
      };
}

export async function estimateAudience(database: Database, request: Request): Promise<Estimate> {
  const { workspaceId, match } = request;
  await requireList(database, request);
  await requireAudience(database, request);
  const [leads, storedCountries, estimateMatches, newest] = await Promise.all([
    readLeads(database, request),
    readCompanyCountries(database, workspaceId),
    readRates(database, workspaceId),
    listTicks(database, request),
  ]);
  const companyCountries = storedCountries ?? request.companyCountries;
  const { counts, decide } = createPeopleChooser(leads, (text) => text);
  const platforms = companyCountries === undefined ? [] : request.platforms;
  const chosen = platforms.map((platform) => {
    const chooser = decide({ platform, match, companyCountries: companyCountries ?? [] });
    const { going, leftOut, people } = chooser.choose('assumed');
    return { platform, chooser, going, assumed: { leftOut, upTo: people.length } };
  });
  const needs = describeNeeds({ chosen, match, newest });
  const offered = new Set(needs.answers.map(({ how }) => how));

  function countPlatform({ assumed, chooser, going, platform }: (typeof chosen)[number]) {
    const facts = { going, given: readGivenTicks(newest, platform, match), offered, platform };
    const describe = ({ leftOut, upTo }: typeof assumed) => ({
      upTo,
      about: estimateMatches(platform, upTo),
      nobodyBecause: upTo > 0 ? null : explainNobody(platform, match, leftOut),
      leftOut,
    });
    const withEveryTick =
      needs.otherAnswers === 0 ? assumed : chooser.count({ answers: offered, hasUsNotice: true });
    return {
      platform,
      ...describe(withEveryTick),
      withoutTicks: listTickGaps(listAskedTicks(facts)).map((missing) => ({
        missing,
        ...describe(chooser.count(confirmWithout(missing, facts))),
      })),
    };
  }

  return { leadCount: leads.length, ...counts, platforms: chosen.map(countPlatform), needs };
}
