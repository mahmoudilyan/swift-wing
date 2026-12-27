import type { AudienceLead } from '@swift-wing/database';
import type { AudienceMatch, EstimateInput, NobodyReason } from '@swift-wing/shared';
import { describeLead, readLeadDetails } from './describe-lead.ts';
import { normalizeEmail, normalizePhone, readMemberKey } from './match-keys.ts';
import { matchingRules } from './matching-rules.ts';
import type { AdPlatformName } from './platform-error.ts';

export type MatchCount = {
  platform: AdPlatformName;
  usable: number;
  nobodyBecause: NobodyReason | null;
};

export type MatchCounts = {
  leadCount: number;
  withNameAndCompany: number;
  withEmail: number;
  withPhone: number;
  platforms: MatchCount[];
};

const nameOnly: AudienceMatch = { name: true, email: false, phone: false };

function explainNobody(platform: AdPlatformName, match: AudienceMatch): NobodyReason {
  if (platform === 'linkedin') {
    return match.name && !match.email ? 'no_names' : 'no_emails';
  }
  if (match.phone) {
    return match.email ? 'no_emails_or_phones' : 'no_phones';
  }
  return match.email ? 'no_emails' : 'no_emails_or_phones';
}

export function createMatchCounter({
  platforms,
  match,
}: Pick<EstimateInput, 'match' | 'platforms'>) {
  const totals = { leadCount: 0, withNameAndCompany: 0, withEmail: 0, withPhone: 0 };
  const people = platforms.map((platform) => ({
    platform,
    rules: matchingRules[platform],
    keys: new Set<string>(),
    hasFoundDetails: false,
  }));

  function countDetails(lead: AudienceLead) {
    const { email, phone, countryCode } = readLeadDetails(lead);
    totals.leadCount += 1;
    totals.withEmail += Number(normalizeEmail(email) !== undefined);
    totals.withPhone += Number(normalizePhone(phone, countryCode) !== undefined);
    totals.withNameAndCompany += Number(
      describeLead(lead, matchingRules.linkedin, nameOnly) !== undefined,
    );
  }

  function add(lead: AudienceLead) {
    if (lead.isOptedOut) {
      return;
    }
    countDetails(lead);
    for (const counted of people) {
      const { keys, rules } = counted;
      const details = describeLead(lead, rules, match);
      const key = details && readMemberKey(details);
      if (key !== undefined) {
        keys.add(key);
      } else if (!rules.acceptsFoundDetails && !counted.hasFoundDetails) {
        const everyDetail = { ...rules, acceptsFoundDetails: true };
        counted.hasFoundDetails = describeLead(lead, everyDetail, match) !== undefined;
      }
    }
  }

  function read(): MatchCounts {
    return {
      ...totals,
      platforms: people.map(({ platform, keys, hasFoundDetails }) => {
        const reason = hasFoundDetails ? 'found_details' : explainNobody(platform, match);
        return { platform, usable: keys.size, nobodyBecause: keys.size > 0 ? null : reason };
      }),
    };
  }

  return { add, read };
}
