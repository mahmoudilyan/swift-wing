import type { SourceCompany } from '@swift-wing/enrichment';
import type {
  CheckedCompany,
  CheckSite,
  CompanyQuery,
  SiteCheck,
  TechnologySlug,
} from '@swift-wing/shared';
import { canBeCompany, findSourceCountry, isOutside, judgeCompany } from './judge-company.ts';

const checksAtOnce = 20;

export type CheckContext = {
  checkSite: CheckSite;
  now: () => Date;
  onProgress: () => void;
};
type CheckRequest = {
  query: CompanyQuery;
  searched: readonly TechnologySlug[];
  wantedCount: number;
};

export function createUnread(checkedAt: Date): SiteCheck {
  return {
    state: 'blocked',
    technologies: [],
    missingTechnologies: [],
    countryHint: null,
    emails: [],
    phones: [],
    whatsapp: null,
    instagram: null,
    checkedAt,
  };
}

export async function checkCompanies(
  { checkSite, now, onProgress }: CheckContext,
  sources: readonly SourceCompany[],
  { query, searched, wantedCount }: CheckRequest,
) {
  const reachable = sources.filter(canBeCompany);
  const inside = reachable.filter((source) => !isOutside(findSourceCountry(source), query));
  const counts = { checked: 0, gone: 0, outside: reachable.length - inside.length, unfit: 0 };
  const companies: CheckedCompany[] = [];

  async function judge(source: SourceCompany) {
    const check = await checkSite(source.domain).catch(() => createUnread(now()));
    onProgress();
    return judgeCompany(source, check, { query, searched });
  }

  for (let start = 0; start < inside.length; start += checksAtOnce) {
    if (companies.length >= wantedCount) {
      break;
    }
    const batch = inside.slice(start, start + checksAtOnce);
    counts.checked += batch.length;
    for (const verdict of await Promise.all(batch.map(judge))) {
      if (verdict.kind === 'usable') {
        companies.push(verdict.company);
      } else {
        counts[verdict.kind] += 1;
      }
    }
  }
  return { companies, counts };
}
