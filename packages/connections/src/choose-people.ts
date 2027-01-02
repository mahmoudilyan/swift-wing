import type { AudienceLead } from '@swift-wing/database';
import { decideAdLead, findAdLevel, hasAgreed, hasConfirmedAgreement } from '@swift-wing/shared';
import type {
  AdCountryRule,
  AdLead,
  AdLevel,
  AdPlatform,
  AskedPerson,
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
import { hasBlockedName, splitOptedOut } from './opted-out-leads.ts';
import type { BlockedDetails } from './opted-out-leads.ts';

export type AudienceRequest = {
  platform: AdPlatform;
  match: AudienceMatch;
  companyCountries: readonly string[];
  confirmed: Confirmed;
  rules?: readonly AdCountryRule[];
};

export type GoingPerson = AskedPerson & { person: number };
export type UnconfirmedPerson = GoingPerson & {
  waiting: readonly MatchDetails[];
  hasAgreed: boolean;
  country: string | null;
  reasons: readonly LeftOutReason[];
};

export type ChosenPeople = {
  people: MatchDetails[];
  going: GoingPerson[];
  unconfirmed: UnconfirmedPerson[];
  leadCount: number;
  leftOut: LeftOutGroup[];
};

type HashText = ReturnType<typeof rememberHashes>;
type PersonTools = {
  blocked: BlockedDetails;
  findLevel: FindLevel;
  hash: HashText;
};
type Candidate = { details: ChosenDetails; lead: AdLead };
type Answer = { details: MatchDetails } | { reason: LeftOutReason };

type Level = ReturnType<typeof findAdLevel>;
type FindLevel = (leads: readonly KnownLead[]) => Level;

const lostPerson: Level = { level: 'closed', country: null };

function createLevelFinder({ platform, companyCountries, rules }: AudienceRequest): FindLevel {
  const known = new Map<string, Level>();
  return (leads) => {
    if (leads.some(({ source }) => source.isPersonLost)) {
      return lostPerson;
    }
    const people = leads.flatMap(({ countries }) => countries);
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

function toCandidate(known: KnownLead, platform: AdPlatform, blocked: BlockedDetails): Candidate {
  const { plain, source } = known;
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
        isBlocked: isNameBlocked || hasBlockedName(known, blocked),
      },
      email: {
        isPresent: details.email !== undefined,
        isFound: origins.work_email !== undefined,
        isBlocked: isOptedOut,
      },
      phone: {
        isPresent: details.phone !== undefined,
        isFound: origins.phone !== undefined,
        isBlocked: isPhoneBlocked || blocked.phones.has(plain.phone ?? ''),
      },
    },
  };
}

function createGroups(counted: readonly LeftOutGroup[] = []) {
  const keyOf = (country: string | null, reason: LeftOutReason) => `${country ?? ''} ${reason}`;
  const groups = new Map(counted.map((group) => [keyOf(group.country, group.reason), group]));
  return {
    add(country: string | null, reason: LeftOutReason, count = 1) {
      const key = keyOf(country, reason);
      if (count === 0) {
        return;
      }
      groups.set(key, { country, reason, count: (groups.get(key)?.count ?? 0) + count });
    },
    list: () =>
      [...groups.values()]
        .filter(({ count }) => count > 0)
        .toSorted((left, right) => right.count - left.count),
  };
}

export function countAsSent(
  leftOut: readonly LeftOutGroup[],
  people: readonly Pick<UnconfirmedPerson, 'country' | 'reasons'>[],
): LeftOutGroup[] {
  const groups = createGroups(leftOut);
  for (const { country, reasons } of people) {
    for (const reason of reasons) {
      groups.add(country, reason, -1);
    }
    groups.add(country, 'same_person', reasons.length - 1);
  }
  return groups.list();
}

function readAgreedOn({ agreement }: AdLead, { platform, confirmed }: AudienceRequest) {
  return platform === 'google_ads' && hasConfirmedAgreement(confirmed, { agreement })
    ? agreement?.on
    : undefined;
}

function decide(
  { details, lead }: Candidate,
  request: AudienceRequest,
  { level, hash }: { level: AdLevel; hash: HashText },
): Answer {
  const { platform, match, confirmed } = request;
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
  if (hashed === undefined) {
    return { reason: 'no_details' };
  }
  const agreedOn = readAgreedOn(lead, request);
  return { details: agreedOn === undefined ? hashed : { ...hashed, agreedOn } };
}

function listDetails(answers: readonly Answer[]) {
  return answers.flatMap((answer) => ('details' in answer ? [answer.details] : []));
}

function listAnswers(
  candidates: readonly Candidate[],
  decisions: readonly Answer[],
  level: AdLevel,
): string[] {
  const answers = candidates.flatMap(({ lead }, index) => {
    const decision = decisions[index];
    return decision !== undefined && 'details' in decision ? (lead.agreement?.how ?? []) : [];
  });
  return level === 'agreement' ? [...new Set(answers)] : [];
}

function decidePerson(
  leads: readonly KnownLead[],
  request: AudienceRequest,
  { blocked, findLevel, hash }: PersonTools,
) {
  const { country, level } = findLevel(leads);
  const tools = { level, hash };
  const candidates = leads.map((lead) => toCandidate(lead, request.platform, blocked));
  const answers = candidates.map((candidate) => decide(candidate, request, tools));
  const reasons = answers.flatMap((answer) => ('reason' in answer ? [answer.reason] : []));
  const isWaiting = reasons.length === leads.length && reasons.includes('not_confirmed');
  const assumed = { ...request, confirmed: 'assumed' as const };
  const possible = isWaiting
    ? candidates.map((candidate) => decide(candidate, assumed, tools))
    : answers;
  return {
    country,
    level,
    reasons,
    answers: listAnswers(candidates, possible, level),
    details: listDetails(answers)[0],
    waiting: isWaiting ? listDetails(possible) : [],
    hasAgreed: candidates.some(({ lead }) => hasAgreed(lead)),
  };
}

type PreparedPeople = {
  optedOut: readonly KnownLead[];
  people: readonly (readonly KnownLead[])[];
  blocked: BlockedDetails;
  hash: HashText;
  leadCount: number;
};

function choose(
  { blocked, hash, leadCount, optedOut, people }: PreparedPeople,
  request: AudienceRequest,
): ChosenPeople {
  const findLevel = createLevelFinder(request);
  const tools = { blocked, findLevel, hash };
  const groups = createGroups();
  const chosen = new Map<string, MatchDetails>();
  const going: GoingPerson[] = [];
  const unconfirmed: UnconfirmedPerson[] = [];
  for (const lead of optedOut) {
    groups.add(findLevel([lead]).country, 'do_not_contact');
  }
  for (const [person, leads] of people.entries()) {
    const { details, ...decided } = decidePerson(leads, request, tools);
    const { answers, country, level, reasons, waiting } = decided;
    const key = details && readMemberKey(details);
    if (details === undefined || key === undefined) {
      reasons.forEach((reason) => {
        groups.add(country, reason);
      });
      unconfirmed.push(...(waiting.length === 0 ? [] : [{ ...decided, person }]));
    } else {
      groups.add(country, 'same_person', leads.length - Number(!chosen.has(key)));
      chosen.set(key, chosen.get(key) ?? details);
      going.push({ person, level, answers });
    }
  }
  return { people: [...chosen.values()], going, unconfirmed, leadCount, leftOut: groups.list() };
}

export function createPeopleChooser(
  leads: readonly AudienceLead[],
  hash: HashText = rememberHashes(),
) {
  const known = leads.map(readKnownLead);
  const { blocked, optedOut, reachable } = splitOptedOut(known);
  const prepared = {
    optedOut,
    people: groupPeople(reachable),
    blocked,
    hash,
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
