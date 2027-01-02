import type { AudienceLead } from '@swift-wing/database';
import {
  decideAdLead,
  findAdLevel,
  hasAgreed,
  hasConfirmedAgreement,
  isLeadConfirmed,
  sortLeftOut,
} from '@swift-wing/shared';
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

function createLevelFinder({ platform, companyCountries, rules }: Conditions): FindLevel {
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
    list: () => sortLeftOut([...groups.values()].filter(({ count }) => count > 0)),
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

type Conditions = Omit<AudienceRequest, 'confirmed'>;

function decide(
  { details, lead }: Candidate,
  { platform, match }: Conditions,
  { level, hash }: { level: AdLevel; hash: HashText },
): Answer {
  const decision = decideAdLead({ platform, level, match, lead, confirmed: 'assumed' });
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
  if (level !== 'agreement') {
    return [];
  }
  return answers.length < 2 ? answers : [...new Set(answers)];
}

function decidePerson(
  leads: readonly KnownLead[],
  conditions: Conditions,
  { blocked, findLevel, hash }: PersonTools,
) {
  const { country, level } = findLevel(leads);
  const candidates = leads.map((lead) => toCandidate(lead, conditions.platform, blocked));
  return {
    country,
    level,
    candidates,
    possible: candidates.map((candidate) => decide(candidate, conditions, { level, hash })),
  };
}

type DecidedPerson = ReturnType<typeof decidePerson>;

function confirm(
  answer: Answer,
  lead: AdLead | undefined,
  { confirmed, level, platform }: { confirmed: Confirmed; level: AdLevel; platform: AdPlatform },
): Answer {
  if ('reason' in answer || lead === undefined) {
    return answer;
  }
  if (!isLeadConfirmed(confirmed, level, lead)) {
    return { reason: 'not_confirmed' };
  }
  const { agreement } = lead;
  return platform === 'google_ads' &&
    agreement !== null &&
    hasConfirmedAgreement(confirmed, { agreement })
    ? { details: { ...answer.details, agreedOn: agreement.on } }
    : answer;
}

function confirmPerson(
  { candidates, level, possible }: DecidedPerson,
  platform: AdPlatform,
  confirmed: Confirmed,
): Answer[] {
  return possible.map((answer, index) =>
    confirm(answer, candidates[index]?.lead, { confirmed, level, platform }),
  );
}

function listReasons(answers: readonly Answer[]) {
  return answers.flatMap((answer) => ('reason' in answer ? [answer.reason] : []));
}

function describeStaying(
  { candidates, country, level, possible }: DecidedPerson,
  answers: readonly Answer[],
): Omit<UnconfirmedPerson, 'person'> {
  return {
    country,
    level,
    reasons: listReasons(answers),
    answers: listAnswers(candidates, possible, level),
    waiting: listDetails(possible),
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

type Visit = (one: DecidedPerson, person: number, answers: readonly Answer[]) => void;

function decidePeople(
  { blocked, hash, leadCount, optedOut, people }: PreparedPeople,
  conditions: Conditions,
) {
  const findLevel = createLevelFinder(conditions);
  const tools = { blocked, findLevel, hash };
  const decided = people.map((leads) => decidePerson(leads, conditions, tools));

  function sortPeople(confirmed: Confirmed, visit?: { going: Visit; staying: Visit }) {
    const groups = createGroups();
    const chosen = new Map<string, MatchDetails>();
    for (const lead of optedOut) {
      groups.add(findLevel([lead]).country, 'do_not_contact');
    }
    for (const [person, one] of decided.entries()) {
      const answers = confirmPerson(one, conditions.platform, confirmed);
      const details = answers.find((answer) => 'details' in answer)?.details;
      const key = details && readMemberKey(details);
      if (details === undefined || key === undefined) {
        listReasons(answers).forEach((reason) => {
          groups.add(one.country, reason);
        });
        visit?.staying(one, person, answers);
      } else {
        groups.add(one.country, 'same_person', answers.length - Number(!chosen.has(key)));
        chosen.set(key, chosen.get(key) ?? details);
        visit?.going(one, person, answers);
      }
    }
    return { chosen, leftOut: groups.list() };
  }

  return {
    choose(confirmed: Confirmed): ChosenPeople {
      const going: GoingPerson[] = [];
      const unconfirmed: UnconfirmedPerson[] = [];
      const { chosen, leftOut } = sortPeople(confirmed, {
        going({ candidates, level }, person, answers) {
          going.push({ person, level, answers: listAnswers(candidates, answers, level) });
        },
        staying(one, person, answers) {
          if (answers.some((answer) => 'reason' in answer && answer.reason === 'not_confirmed')) {
            unconfirmed.push({ ...describeStaying(one, answers), person });
          }
        },
      });
      return { people: [...chosen.values()], going, unconfirmed, leadCount, leftOut };
    },
    count(confirmed: Confirmed) {
      const { chosen, leftOut } = sortPeople(confirmed);
      return { upTo: chosen.size, leftOut };
    },
  };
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
      withNameAndCompany: count('nameAndCompany'),
      withEmail: count('email'),
      withPhone: count('phone'),
    },
    decide: (conditions: Conditions) => decidePeople(prepared, conditions),
  };
}

export function choosePeople(
  leads: readonly AudienceLead[],
  request: AudienceRequest,
): ChosenPeople {
  return createPeopleChooser(leads).decide(request).choose(request.confirmed);
}
