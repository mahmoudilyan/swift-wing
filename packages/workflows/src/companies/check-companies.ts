import type { Build, CompanyResult, PendingCompany } from '@swift-wing/database';
import { findTechnology } from '@swift-wing/shared';
import type { CheckSite, CompanyQuery, SiteCheck, SiteWait } from '@swift-wing/shared';
import { checkInPace } from '../websites/check-in-pace.ts';
import type { WebsiteLeft } from '../websites/check-in-pace.ts';
import { judgeCompany } from './judge-company.ts';

const checksAtOnce = 20;
const checkingMs = 20_000;
const mostRefusals = 3;
const fewestOnSharedNetwork = 3;

type CheckContext = { checkSite: CheckSite; onProgress: () => void };
type Item = PendingCompany & { domain: string };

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
    tiktok: null,
    snapchat: null,
    commercialRegistration: null,
    productCount: null,
    checkedAt,
  };
}

export function isSharedNetwork(
  network: string,
  pending: readonly Pick<PendingCompany, 'network'>[],
) {
  return (
    findTechnology(network) !== undefined ||
    pending.filter((other) => other.network === network).length >= fewestOnSharedNetwork
  );
}

function countOwnRefusals(
  { refusals, website }: WebsiteLeft<Item>,
  pending: readonly Pick<PendingCompany, 'network'>[],
) {
  const isOwn = ({ hasAnsweredOthers, network }: SiteWait) =>
    hasAnsweredOthers || !isSharedNetwork(network, pending);
  return website.refusals + refusals.filter(isOwn).length;
}

export async function checkCompanies(
  { checkSite, onProgress }: CheckContext,
  {
    build: { addedCount, pending, requestedCount },
    query,
  }: { build: Pick<Build, 'addedCount' | 'pending' | 'requestedCount'>; query: CompanyQuery },
) {
  const results: CompanyResult[] = [];
  let usableCount = 0;
  const items = pending.map((item): Item => ({ ...item, domain: item.company.domain }));
  const waiting = await checkInPace(items, {
    ...{ atOnce: checksAtOnce, checkSite, onProgress },
    endsAt: Date.now() + checkingMs,
    isEnough: () => usableCount >= requestedCount - addedCount,
    onAnswer: ({ company, domain, searched }, check) => {
      const verdict = judgeCompany(company, check, { query, searched });
      usableCount += verdict.kind === 'usable' ? 1 : 0;
      results.push({ ...verdict, domain, network: check.network ?? null });
    },
  });
  const networks = waiting.map(({ wait, website }) => ({
    network: wait?.network ?? website.network,
  }));
  const left = waiting.map((one, place) => ({
    company: one.website.company,
    searched: one.website.searched,
    network: networks[place]?.network ?? null,
    refusals: countOwnRefusals(one, networks),
    wait: one.wait,
  }));
  const isHopeless = ({ refusals }: { refusals: number }) => refusals >= mostRefusals;
  return {
    results: [
      ...results,
      ...left.filter(isHopeless).map(({ company: { domain }, network }) => ({
        ...{ domain, network },
        kind: 'unchecked' as const,
      })),
    ],
    left: left.filter((one) => !isHopeless(one)),
    usableCount,
  };
}

export type CompanyLeft = Awaited<ReturnType<typeof checkCompanies>>['left'][number];
