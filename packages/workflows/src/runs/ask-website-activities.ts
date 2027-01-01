import type { EnrichmentInputs } from '@swift-wing/enrichment';
import type { FoundValue, TregOutcome } from '@swift-wing/enrichment/treg';
import {
  findTechnologyName,
  findToolName,
  readCompanyAddress,
  sharedStoreHosts,
} from '@swift-wing/shared';
import type { CheckSite, SiteAnswer, SiteCheck, SiteWait, StoreField } from '@swift-wing/shared';
import { setTimeout as sleep } from 'node:timers/promises';

const longestWaitMs = 20_000;
const free = {
  charge: { micros: 0, source: 'treg' },
  trace: { tregCallId: null, servedVia: null },
} as const;

const readers: Record<StoreField, (check: SiteCheck) => string | null> = {
  whatsapp: ({ whatsapp }) => whatsapp,
  instagram: ({ instagram }) => instagram,
  tiktok: ({ tiktok }) => tiktok,
  snapchat: ({ snapchat }) => snapchat,
  commercial_registration: ({ commercialRegistration }) => commercialRegistration,
  tools: ({ technologies, tools = [] }) =>
    [...technologies.map(findTechnologyName), ...tools.map(findToolName)].join(', '),
  product_count: ({ productCount }) => productCount?.toString() ?? null,
};

export function readWebsiteInput({ domain }: EnrichmentInputs): string | null {
  const address = readCompanyAddress(domain ?? '');
  return address === undefined || sharedStoreHosts.includes(address) ? null : address;
}

async function waitForTurn(checkSite: CheckSite, address: string): Promise<SiteAnswer> {
  const endsAt = Date.now() + longestWaitMs;
  for (;;) {
    const answer = await checkSite(address);
    const isOver =
      answer.state !== 'waiting' || answer.wasRefused || Date.now() + answer.waitMs > endsAt;
    if (isOver) {
      return answer;
    }
    await sleep(Math.max(1, answer.waitMs));
  }
}

function putOff({ waitMs, wasRefused }: SiteWait): TregOutcome<FoundValue> {
  return {
    kind: 'failed_retryable',
    reason: 'rate_limited',
    retryAfterMs: Math.max(1, waitMs),
    countsAsSend: wasRefused,
    trace: free.trace,
  };
}

export async function askWebsite(
  checkSite: CheckSite,
  { address, field }: { address: string; field: StoreField },
): Promise<TregOutcome<FoundValue>> {
  const answer = await waitForTurn(checkSite, address);
  if (answer.state === 'waiting') {
    return putOff(answer);
  }
  const value = readers[field](answer);
  if (value !== null && value !== '') {
    return { kind: 'found', value: { value, verification: null }, ...free };
  }
  return answer.state === 'blocked' || answer.isCut === true
    ? { kind: 'failed_final', reason: 'provider_failed', ...free }
    : { kind: 'not_found', ...free };
}
