import type { AudienceLead } from '@swift-wing/database';
import { decideAdLead, findAdLevel } from '@swift-wing/shared';
import type {
  AdCountryRule,
  AdLead,
  AdLevel,
  AdPlatform,
  AudienceMatch,
  Confirmed,
  LeftOutGroup,
  LeftOutReason,
} from '@swift-wing/shared';
import type { MatchDetails } from './ad-platform.ts';
import { groupPeople, readKnownLead } from './known-leads.ts';
import type { KnownLead } from './known-leads.ts';
import { hashDetails, readMemberKey, rememberHashes } from './match-keys.ts';
import type { ChosenDetails } from './match-keys.ts';
import { matchingRules } from './matching-rules.ts';

export type AudienceRequest = {
  platform: AdPlatform;
  match: AudienceMatch;
  companyCountries: readonly string[];
  confirmed: Confirmed;
  rules?: readonly AdCountryRule[];
};

export type ChosenPeople = {
  people: MatchDetails[];
  unconfirmed: MatchDetails[];
  leadCount: number;
  leftOut: LeftOutGroup[];
};

type HashText = ReturnType<typeof rememberHashes>;
type PersonTools = {
  blockedPhones: ReadonlySet<string>;
  findLevel: FindLevel;
  hash: HashText;
};
type Candidate = { details: ChosenDetails; lead: AdLead };
type Answer = { details: MatchDetails } | { reason: LeftOutReason };

type Level = ReturnType<typeof findAdLevel>;
type FindLevel = (leads: readonly KnownLead[]) => Level;

function createLevelFinder({ platform, companyCountries, rules }: AudienceRequest): FindLevel {
  const known = new Map<string, Level>();
  return (leads) => {
    const people = leads.map(({ countries }) => countries);
    const places = people
      .map(({ lead, isLeadFound, hints }) => `${lead} ${isLeadFound} ${hints.join(' ')}`)
      .join('|');
    const level =
      known.get(places) ??
      findAdLevel({
        platform,
        companyCountries,
        people,
        ...(rules === undefined ? {} : { rules }),
      });
    known.set(places, level);
    return level;
  };
}

function toCandidate(
  { plain, source }: KnownLead,
  platform: AdPlatform,
  blockedPhones: ReadonlySet<string>,
): Candidate {
  const details = matchingRules[platform].chooseDetails(plain);
  const { agreement, isNameBlocked, isOptedOut, isPhoneBlocked, origins } = source;
  return {
    details,
    lead: {
      isOptedOut,
      agreement,
      name: {
        isPresent: details.nameAndCompany !== undefined,
        isFound: origins.name !== undefined,
        isBlocked: isNameBlocked,
      },
      email: {
        isPresent: details.email !== undefined,
        isFound: origins.work_email !== undefined,
        isBlocked: isOptedOut,
      },
      phone: {
        isPresent: details.phone !== undefined,
        isFound: origins.phone !== undefined,
        isBlocked: isPhoneBlocked || blockedPhones.has(plain.phone ?? ''),
      },
    },
  };
}

function createGroups() {
  const groups = new Map<string, LeftOutGroup>();
  return {
    add(country: string | null, reason: LeftOutReason, count = 1) {
      const key = `${country ?? ''} ${reason}`;
      if (count === 0) {
        return;
      }
      groups.set(key, { country, reason, count: (groups.get(key)?.count ?? 0) + count });
    },
    list: () => [...groups.values()].toSorted((left, right) => right.count - left.count),
  };
}

function decide(
  { details, lead }: Candidate,
  { platform, match, confirmed }: AudienceRequest,
  { level, hash }: { level: AdLevel; hash: HashText },
): Answer {
  const decision = decideAdLead({ platform, level, match, lead, confirmed });
  if ('reason' in decision) {
    return decision;
  }
  const { ways } = decision;
  const sent = {
    email: ways.email ? details.email : undefined,
    phone: ways.phone ? details.phone : undefined,
    nameAndCompany: ways.name ? details.nameAndCompany : undefined,
  };
  const hashed = hashDetails(sent, '', hash);
  return hashed === undefined ? { reason: 'no_details' } : { details: hashed };
}

function findDetails(answers: readonly Answer[]) {
  return answers.flatMap((answer) => ('details' in answer ? [answer.details] : []))[0];
}

function decidePerson(
  leads: readonly KnownLead[],
  request: AudienceRequest,
  { blockedPhones, findLevel, hash }: PersonTools,
) {
  const { country, level } = findLevel(leads);
  const tools = { level, hash };
  const candidates = leads.map((lead) => toCandidate(lead, request.platform, blockedPhones));
  const answers = candidates.map((candidate) => decide(candidate, request, tools));
  const reasons = answers.flatMap((answer) => ('reason' in answer ? [answer.reason] : []));
  const isWaiting = reasons.length === leads.length && reasons.includes('not_confirmed');
  const assumed = { ...request, confirmed: 'assumed' as const };
  return {
    country,
    reasons,
    details: findDetails(answers),
    unconfirmed: isWaiting
      ? findDetails(candidates.map((candidate) => decide(candidate, assumed, tools)))
      : undefined,
  };
}

type PreparedPeople = {
  optedOut: readonly KnownLead[];
  people: readonly (readonly KnownLead[])[];
  blockedPhones: ReadonlySet<string>;
  hash: HashText;
  leadCount: number;
};

function choose(
  { blockedPhones, hash, leadCount, optedOut, people }: PreparedPeople,
  request: AudienceRequest,
): ChosenPeople {
  const findLevel = createLevelFinder(request);
  const tools = { blockedPhones, findLevel, hash };
  const groups = createGroups();
  const chosen = new Map<string, MatchDetails>();
  const unconfirmed: MatchDetails[] = [];
  for (const lead of optedOut) {
    groups.add(findLevel([lead]).country, 'do_not_contact');
  }
  for (const leads of people) {
    const { country, details, reasons, unconfirmed: waiting } = decidePerson(leads, request, tools);
    const key = details && readMemberKey(details);
    if (details === undefined || key === undefined) {
      reasons.forEach((reason) => {
        groups.add(country, reason);
      });
      unconfirmed.push(...(waiting === undefined ? [] : [waiting]));
    } else {
      groups.add(country, 'same_person', leads.length - Number(!chosen.has(key)));
      chosen.set(key, chosen.get(key) ?? details);
    }
  }
  return { people: [...chosen.values()], unconfirmed, leadCount, leftOut: groups.list() };
}

export function createPeopleChooser(leads: readonly AudienceLead[]) {
  const known = leads.map(readKnownLead);
  const optedOut = known.filter(({ source }) => source.isOptedOut);
  const reachable = known.filter(({ source }) => !source.isOptedOut);
  const prepared = {
    optedOut,
    people: groupPeople(reachable),
    blockedPhones: new Set(optedOut.flatMap(({ plain }) => plain.phone ?? [])),
    hash: rememberHashes(),
    leadCount: leads.length,
  };
  const count = (detail: 'email' | 'nameAndCompany' | 'phone') =>
    reachable.filter(({ plain }) => plain[detail] !== undefined).length;
  return {
    counts: {
      reachable: reachable.length,
      withNameAndCompany: count('nameAndCompany'),
      withEmail: count('email'),
      withPhone: count('phone'),
    },
    choose: (request: AudienceRequest) => choose(prepared, request),
  };
}

export function choosePeople(
  leads: readonly AudienceLead[],
  request: AudienceRequest,
): ChosenPeople {
  return createPeopleChooser(leads).choose(request);
}

export function describeEveryWay(
  lead: AudienceLead,
  platform: AdPlatform,
): MatchDetails | undefined {
  const { plain } = readKnownLead(lead);
  return hashDetails(matchingRules[platform].chooseDetails(plain), '');
}
