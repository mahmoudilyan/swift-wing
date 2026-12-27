import { createHash } from 'node:crypto';
import {
  keepMatchWays,
  normalizeEmail,
  readIdentifiers,
  readMemberKey,
} from '@swift-wing/connections';
import type {
  AdPlatform,
  ConnectionAccess,
  LeadDetails,
  MatchDetails,
} from '@swift-wing/connections';
import type { AudienceLead, BatchMember, PlannedMember, TargetRecord } from '@swift-wing/database';
import { findCountryCode } from '@swift-wing/shared';
import { z } from 'zod';

type Owner = Pick<TargetRecord, 'id' | 'workspaceId'>;

const text = z.string().optional();
const detailsSchema = z.object({
  emailHash: text,
  phoneHash: text,
  firstName: text,
  lastName: text,
  company: text,
  jobTitle: text,
  countryCode: text,
});

const nothing = {
  emailHash: undefined,
  phoneHash: undefined,
  firstName: undefined,
  lastName: undefined,
  company: undefined,
  jobTitle: undefined,
  countryCode: undefined,
};

function placeOf({ id, workspaceId }: Owner) {
  return { workspaceId, recordId: id, column: 'details' };
}

function requireVault({ vault }: ConnectionAccess) {
  if (vault === undefined) {
    throw new Error('CONNECTION_KEY is not set');
  }
  return vault;
}

function toLeadDetails({ lead }: AudienceLead): LeadDetails {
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
  found: AudienceLead,
  adapter: Pick<AdPlatform, 'limits' | 'toMatchDetails'>,
  ways: { name: boolean; email: boolean; phone: boolean },
): MatchDetails | undefined {
  const takesFound = adapter.limits.acceptsFoundDetails;
  const lead = keepMatchWays(toLeadDetails(found), {
    nameAndCompany: ways.name,
    email: ways.email && (takesFound || found.isEmailOwn),
    phone: ways.phone && (takesFound || found.isPhoneOwn),
  });
  return adapter.toMatchDetails({ lead, memberId: '' });
}

export function planMember(
  access: ConnectionAccess,
  owner: Owner,
  details: MatchDetails,
): PlannedMember[] {
  const memberKey = readMemberKey(details);
  if (memberKey === undefined) {
    return [];
  }
  const stored = JSON.stringify(detailsSchema.parse(details));
  return [
    {
      memberKey,
      identifiers: readIdentifiers(details),
      details: requireVault(access).seal(stored, placeOf(owner)),
      detailsHash: createHash('sha256').update(stored).digest('hex'),
    },
  ];
}

export function openDetails(
  access: ConnectionAccess,
  owner: Owner,
  { id, details, sentDetails, identifiers }: BatchMember,
): MatchDetails {
  const sealed = sentDetails ?? details;
  const opened = sealed === null ? undefined : requireVault(access).open(sealed, placeOf(owner));
  if (opened === undefined) {
    const [identifier] = identifiers;
    return { ...nothing, memberId: id, emailHash: identifier, phoneHash: identifier };
  }
  return { ...nothing, ...detailsSchema.parse(JSON.parse(opened)), memberId: id };
}

export function listEmailIdentifiers(
  { toMatchDetails }: Pick<AdPlatform, 'toMatchDetails'>,
  email: string,
): readonly string[] {
  const details = toMatchDetails({
    memberId: '',
    lead: {
      name: undefined,
      company: undefined,
      jobTitle: undefined,
      phone: undefined,
      countryCode: undefined,
      email: normalizeEmail(email),
    },
  });
  return details === undefined ? [] : readIdentifiers(details);
}
