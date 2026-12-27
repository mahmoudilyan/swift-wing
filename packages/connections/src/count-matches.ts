import type { AudienceLead } from '@swift-wing/database';
import type { AudienceMatch, EstimateInput, NobodyReason } from '@swift-wing/shared';
import { chooseWays, readLeadDetails } from './describe-lead.ts';
import { keepPlainWays, readPlainDetails, readPlainKey } from './match-keys.ts';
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

  function add(lead: AudienceLead) {
    if (lead.isOptedOut) {
      return;
    }
    const plain = readPlainDetails(readLeadDetails(lead));
    totals.leadCount += 1;
    totals.withEmail += Number(plain.email !== undefined);
    totals.withPhone += Number(plain.phone !== undefined);
    totals.withNameAndCompany += Number(plain.nameAndCompany !== undefined);
    for (const counted of people) {
      const { keys, rules } = counted;
      const readKey = (isFoundTaken: boolean) => {
        const ways = chooseWays(lead, { acceptsFoundDetails: isFoundTaken }, match);
        return readPlainKey(rules.chooseDetails(keepPlainWays(plain, ways)));
      };
      const key = readKey(rules.acceptsFoundDetails);
      if (key !== undefined) {
        keys.add(key);
      } else {
        counted.hasFoundDetails ||= readKey(true) !== undefined;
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
