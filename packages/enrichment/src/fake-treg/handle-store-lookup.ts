import { readDomain } from '@swift-wing/shared';
import { readCompanyName } from '../read-company-name.ts';
import type { ProviderAnswer } from './answers.ts';
import { sampleCompanies } from './directory.ts';
import { placeSearchId, readSamplePrice } from './endpoints.ts';
import type { Parameters, StoreSourceId } from './endpoints.ts';
import { readBytes, readParameter } from './sample-person.ts';
import { sampleStores } from './sample-stores.ts';

const answeredLimit = 180;
const otherWebsite = 'https://another-shop.example/';
const domainsByName = new Map([
  ...sampleStores.map(({ domain, title }) => [readCompanyName(title, domain), domain] as const),
  ...sampleCompanies.map(({ domain, name }) => [name, domain] as const),
]);
const companiesByDomain = new Map(sampleCompanies.map((company) => [company.domain, company]));

function isAnswered(endpointId: StoreSourceId, key: string) {
  return readBytes(endpointId + key).readUInt8(0) < answeredLimit;
}

function readNumber(key: string, most: number) {
  return readBytes(key).readUInt32BE(4) % most;
}

function describeCompany(domain: string) {
  const known = companiesByDomain.get(domain);
  return {
    data: {
      domain,
      name: known?.name ?? domain,
      industry: known?.industry ?? 'retail',
      people_count: known?.size ?? 1 + readNumber(domain, 60),
    },
    meta: {},
  };
}

function describePlace(domain: string) {
  return {
    website: `https://${domain}/`,
    rating: 3 + readNumber(domain, 21) / 10,
    review_count: readNumber(`${domain} reviews`, 1500),
  };
}

function describeAd(link: string) {
  return { is_active: true, link_url: link, link_caption: readDomain(link), cards: [] };
}

function describePlaceTask(places: readonly ReturnType<typeof describePlace>[]) {
  const items = places.map(({ rating, review_count, website }) => ({
    url: website,
    rating: { value: rating, votes_count: review_count },
  }));
  return { tasks: [{ status_code: 20_000, result: [{ items }] }] };
}

function describeRows(endpointId: StoreSourceId, asked: string, isFound: boolean) {
  const domain = readDomain(asked) ?? domainsByName.get(asked) ?? 'another-shop.example';
  switch (endpointId) {
    case 'crawl4ai.instagram.user.profile':
    case 'crawl4ai.tiktok.user.profile':
      return isFound
        ? [{ username: asked, followers: readNumber(endpointId + asked, 250_000) }]
        : [];
    case 'crawl4ai.meta-ads.library.search':
      return [describeAd(isFound ? `https://www.${domain}/?utm_source=meta` : otherWebsite)];
    default:
      return [describePlace(isFound ? domain : 'another-shop.example')];
  }
}

const sampleTools = ['HubSpot', 'Zapier', 'Clay', 'Zoho CRM', 'Salesforce', 'Slack', 'Notion'];

function describeTools(domain: string) {
  return {
    company: { domain },
    data: sampleTools
      .filter((name) => readNumber(domain + name, 2) === 0)
      .concat('Excel')
      .map((name, index) => ({
        technology: { name, parent_category: 'Software and tools' },
        jobs: 20 - index,
      })),
  };
}

const listings: Partial<Record<StoreSourceId, (domain: string) => unknown>> = {
  'crawl4ai.companies.enrich': describeCompany,
  'forager.companies.tech_stack': (domain) => ({
    domain,
    similarweb_traffic: 400 + readNumber(`${domain} visits`, 90_000),
  }),
  'jobspipe.companies.technologies': describeTools,
};

function describeAnswer(endpointId: StoreSourceId, asked: string, isFound: boolean) {
  const describe = listings[endpointId];
  if (describe !== undefined) {
    return { status: isFound ? 200 : 404, body: isFound ? describe(asked) : {} };
  }
  const domain = readDomain(asked) ?? domainsByName.get(asked);
  if (endpointId === placeSearchId) {
    const places = isFound && domain !== undefined ? [describePlace(domain)] : [];
    return { status: 200, body: describePlaceTask(places) };
  }
  return { status: 200, body: { rows: describeRows(endpointId, asked, isFound) } };
}

export function answerStore(
  endpointId: StoreSourceId,
  parameters: Parameters,
  isAlwaysMissed: boolean,
): ProviderAnswer {
  const asked =
    readParameter(parameters, 'domain', 'username', 'keyword', 'query', 'company', 'key') ?? '';
  const isFound = !isAlwaysMissed && isAnswered(endpointId, asked);
  const isMiss =
    !isFound && (listings[endpointId] !== undefined || endpointId.endsWith('.profile'));
  return {
    ...describeAnswer(endpointId, asked, isFound),
    costMicros: isMiss ? 0 : readSamplePrice(endpointId),
    isMiss,
  };
}
