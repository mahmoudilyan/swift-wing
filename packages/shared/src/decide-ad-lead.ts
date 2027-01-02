import {
  adCountryRules,
  adLevels,
  cleanCountryCode,
  findAdCountryRule,
} from './ad-country-rules.ts';
import type { AdCountryRule, AdLevel } from './ad-country-rules.ts';
import type { AudienceMatch } from './audience-contract.ts';
import type { AdPlatform } from './workflow-context.ts';

export const leftOutReasons = [
  'do_not_contact',
  'closed',
  'no_agreement',
  'found_details',
  'no_details',
  'not_confirmed',
  'same_person',
] as const;
export type LeftOutReason = (typeof leftOutReasons)[number];

export type LeadCountries = {
  lead: string | null;
  isLeadFound: boolean;
  hints: readonly string[];
};

export type AdDetail = { isPresent: boolean; isFound: boolean; isBlocked: boolean };
export type AdLead = {
  name: AdDetail;
  email: AdDetail;
  phone: AdDetail;
  isOptedOut: boolean;
  agreement: { on: string; how: string } | null;
};
export type Confirmed = 'assumed' | { answers: ReadonlySet<string>; hasUsNotice: boolean };

const details = ['name', 'email', 'phone'] as const;
const platformWays: Record<AdPlatform, AudienceMatch> = {
  linkedin: { name: true, email: true, phone: false },
  meta: { name: false, email: true, phone: true },
  google_ads: { name: false, email: true, phone: true },
};

function findStrictest(levels: readonly AdLevel[]) {
  return levels.reduce<AdLevel>(
    (strictest, level) =>
      adLevels.indexOf(level) > adLevels.indexOf(strictest) ? level : strictest,
    'opt_out',
  );
}

export function findCountryLevel(
  country: string | null,
  platform: AdPlatform,
  rules: readonly AdCountryRule[] = adCountryRules,
): AdLevel {
  const { isOff, level, platforms } = findAdCountryRule(country, rules);
  return isOff || (platforms !== null && !platforms.includes(platform)) ? 'closed' : level;
}

export function findAdLevel({
  platform,
  people,
  companyCountries,
  rules = adCountryRules,
}: {
  platform: AdPlatform;
  people: readonly LeadCountries[];
  companyCountries: readonly string[];
  rules?: readonly AdCountryRule[];
}): { level: AdLevel; country: string | null } {
  const levelOf = (country: string | null) => findCountryLevel(country, platform, rules);
  const own = people.map(({ lead, isLeadFound }) => ({
    country: cleanCountryCode(lead),
    level: isLeadFound ? findStrictest(['agreement', levelOf(lead)]) : levelOf(lead),
  }));
  const known = own.filter(({ country }) => country !== null);
  const unknown = own.filter(({ country }) => country === null);
  const hinted = people.flatMap(({ hints }) =>
    hints.map((country) => ({ country: cleanCountryCode(country), level: levelOf(country) })),
  );
  const ofPerson = [...known, ...hinted, ...unknown];
  const level = findStrictest([
    ...(people.length === 0 || companyCountries.length === 0 ? (['agreement'] as const) : []),
    ...ofPerson.map((found) => found.level),
    ...companyCountries.map(levelOf),
  ]);
  const deciding = ofPerson.find((found) => found.level === level) ?? known[0];
  return { level, country: deciding?.country ?? null };
}

export function listPlatformWays(platform: AdPlatform, match: AudienceMatch) {
  return details.filter((way) => platformWays[platform][way] && match[way]);
}

export function hasAgreed({ agreement }: Pick<AdLead, 'agreement'>) {
  return agreement !== null && agreement.on.trim() !== '' && agreement.how.trim() !== '';
}

export function hasConfirmedAgreement(
  confirmed: Confirmed,
  { agreement }: Pick<AdLead, 'agreement'>,
): boolean {
  return (
    confirmed !== 'assumed' &&
    hasAgreed({ agreement }) &&
    confirmed.answers.has(agreement?.how ?? '')
  );
}

export function isLeadConfirmed(
  confirmed: Confirmed,
  level: AdLevel,
  lead: Pick<AdLead, 'agreement'>,
): boolean {
  if (confirmed === 'assumed') {
    return true;
  }
  return level === 'opt_out' ? confirmed.hasUsNotice : hasConfirmedAgreement(confirmed, lead);
}

function findUsedWays(platform: AdPlatform, level: AdLevel, match: AudienceMatch): AudienceMatch {
  const { name, email, phone } = platformWays[platform];
  return {
    name: name && match.name && level === 'opt_out',
    email: email && match.email,
    phone: phone && match.phone,
  };
}

function isOwn({ isPresent, isFound, isBlocked }: AdDetail) {
  return isPresent && !isFound && !isBlocked;
}

function isOnlyFound({ isPresent, isFound, isBlocked }: AdDetail) {
  return isPresent && isFound && !isBlocked;
}

function findRefusal(lead: AdLead, level: AdLevel): LeftOutReason | undefined {
  if (lead.isOptedOut) {
    return 'do_not_contact';
  }
  if (level === 'closed') {
    return 'closed';
  }
  return level === 'agreement' && !hasAgreed(lead) ? 'no_agreement' : undefined;
}

export function decideAdLead({
  platform,
  level,
  match,
  lead,
  confirmed,
}: {
  platform: AdPlatform;
  level: AdLevel;
  match: AudienceMatch;
  lead: AdLead;
  confirmed: Confirmed;
}): { ways: AudienceMatch } | { reason: LeftOutReason } {
  const refusal = findRefusal(lead, level);
  if (refusal !== undefined) {
    return { reason: refusal };
  }
  const used = findUsedWays(platform, level, match);
  const ways = {
    name: used.name && isOwn(lead.name),
    email: used.email && isOwn(lead.email),
    phone: used.phone && isOwn(lead.phone),
  };
  const hasOwn = details.some((detail) => ways[detail]);
  if (!hasOwn && details.some((detail) => used[detail] && isOnlyFound(lead[detail]))) {
    return { reason: 'found_details' };
  }
  if (!hasOwn) {
    return { reason: 'no_details' };
  }
  return isLeadConfirmed(confirmed, level, lead) ? { ways } : { reason: 'not_confirmed' };
}
