import type { AudienceLead } from '@swift-wing/database';
import { findCountryCode } from '@swift-wing/shared';
import type { AudienceMatch } from '@swift-wing/shared';
import type { LeadDetails, MatchDetails } from './ad-platform.ts';
import { keepMatchWays } from './match-keys.ts';
import type { MatchWays } from './match-keys.ts';
import type { MatchingRules } from './matching-rules.ts';

export function readLeadDetails({ lead }: Pick<AudienceLead, 'lead'>): LeadDetails {
  return {
    name: lead.name ?? undefined,
    company: lead.company ?? undefined,
    jobTitle: lead.job_title ?? undefined,
    email: lead.work_email ?? undefined,
    phone: lead.phone ?? undefined,
    countryCode: lead.country === null ? undefined : findCountryCode(lead.country),
  };
}

type Ownership = Pick<AudienceLead, 'isEmailOwn' | 'isPhoneOwn'>;

export function chooseWays(
  { isEmailOwn, isPhoneOwn }: Ownership,
  { acceptsFoundDetails }: Pick<MatchingRules, 'acceptsFoundDetails'>,
  { name, email, phone }: AudienceMatch,
): MatchWays {
  return {
    nameAndCompany: name,
    email: email && (acceptsFoundDetails || isEmailOwn),
    phone: phone && (acceptsFoundDetails || isPhoneOwn),
  };
}

export function describeLead(
  found: Ownership & Pick<AudienceLead, 'lead'>,
  rules: MatchingRules,
  match: AudienceMatch,
): MatchDetails | undefined {
  const lead = keepMatchWays(readLeadDetails(found), chooseWays(found, rules, match));
  return rules.toMatchDetails({ lead, memberId: '' });
}
