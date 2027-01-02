import { createPeopleChooser } from '@swift-wing/connections';
import {
  findListKind,
  hasAudience,
  listNewestTicks,
  readAudienceLeads,
  readCompanyCountries,
  sumMatches,
} from '@swift-wing/database';
import type { AudienceLead, Database } from '@swift-wing/database';
import { readGivenTicks, roundToTwoDigits } from '@swift-wing/shared';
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
import { countWithoutTicks } from './count-without-ticks.ts';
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

const reasonsAboutDetails: readonly LeftOutReason[] = [
  'found_details',
  'no_details',
  'same_person',
];
type DetailCounts = Pick<Estimate, 'withEmail' | 'withNameAndCompany' | 'withPhone'>;
const countedDetails: Record<NobodyReason, readonly (keyof DetailCounts)[]> = {
  no_emails: ['withEmail'],
  no_emails_or_phones: ['withEmail', 'withPhone'],
  no_phones: ['withPhone'],
  no_names: ['withNameAndCompany'],
  found_details: [],
};

function explainNobody(
  missing: NobodyReason,
  counts: DetailCounts,
  leftOut: readonly LeftOutGroup[],
): NobodyReason | null {
  const reasons = new Set(leftOut.map(({ reason }) => reason));
  if ([...reasons].some((reason) => !reasonsAboutDetails.includes(reason))) {
    return null;
  }
  if (reasons.has('found_details')) {
    return 'found_details';
  }
  return countedDetails[missing].every((detail) => counts[detail] === 0) ? missing : null;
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
      nobodyBecause:
        upTo > 0 ? null : explainNobody(findMissingDetail(platform, match), counts, leftOut),
      leftOut,
    });
    const withEveryTick =
      needs.otherAnswers === 0 ? assumed : chooser.count({ answers: offered, hasUsNotice: true });
    return {
      platform,
      ...describe(withEveryTick),
      withoutTicks: countWithoutTicks(facts, (confirmed) => describe(chooser.count(confirmed))),
    };
  }

  return { leadCount: leads.length, ...counts, platforms: chosen.map(countPlatform), needs };
}
