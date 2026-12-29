import { findKnownSiteCheck, keepSiteCheck } from '@swift-wing/database';
import type { Database } from '@swift-wing/database';
import type { CheckSite } from '@swift-wing/shared';

export function shareSiteChecks({
  checkSite,
  database,
  now,
}: {
  checkSite: CheckSite;
  database: Database;
  now: () => Date;
}): CheckSite {
  return async (domain) => {
    const known = await findKnownSiteCheck(database, { domain, at: now() });
    if (known !== undefined) {
      return known;
    }
    const answer = await checkSite(domain);
    if (answer.state !== 'waiting' && answer.isCut !== true) {
      await keepSiteCheck(database, { domain, check: answer });
    }
    return answer;
  };
}
