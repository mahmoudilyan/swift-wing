import type { AudienceLead } from '@swift-wing/database';
import { findCountryCode } from '@swift-wing/shared';
import type { AudienceMatch } from '@swift-wing/shared';
import type { LeadDetails, MatchDetails } from './ad-platform.ts';
import { keepMatchWays } from './match-keys.ts';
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

export function describeLead(
  found: Pick<AudienceLead, 'isEmailOwn' | 'isPhoneOwn' | 'lead'>,
  { acceptsFoundDetails, toMatchDetails }: MatchingRules,
  ways: AudienceMatch,
): MatchDetails | undefined {
  const lead = keepMatchWays(readLeadDetails(found), {
    nameAndCompany: ways.name,
    email: ways.email && (acceptsFoundDetails || found.isEmailOwn),
    phone: ways.phone && (acceptsFoundDetails || found.isPhoneOwn),
  });
  return toMatchDetails({ lead, memberId: '' });
}
