import type { TechnologySlug } from '@swift-wing/shared';
import type { Page } from './fetch-page.ts';

type Clues = { page: readonly string[]; policy?: readonly string[] };

const clues: Readonly<Record<TechnologySlug, Clues>> = {
  salla: { page: ['.salla.network'], policy: ['s.salla.sa'] },
  zid: { page: ['media.zid.store', 'static.zid.store'], policy: ['.zid.sa'] },
  youcan: { page: ['cdn.youcan.shop', 'static4.youcan.shop', 'assets.youcan.shop'] },
  storeep: { page: ['cdn.storeep.com'] },
  shopify: {
    page: ['cdn.shopify.com', 'monorail-edge.shopifysvc.com', 'extensions.shopifycdn.com'],
  },
  woocommerce: { page: ['wp-content/plugins/woocommerce/'] },
  opencart: {
    page: ['catalog/view/theme', 'catalog/view/javascript', 'index.php?route='],
  },
  tabby: { page: ['checkout.tabby.ai'] },
  tamara: { page: ['cdn.tamara.co'] },
  mispay: { page: [] },
  moyasar: { page: ['cdn.moyasar.com', 'api.moyasar.com'] },
  hyperpay: { page: ['oppwa.com'] },
  webengage: { page: ['widgets.ksa.webengage.com'] },
};
const installments = ['tabby', 'tamara', 'mispay'] as const satisfies readonly TechnologySlug[];
const sallaAddresses: readonly string[] = ['162.159.143.27', '172.66.3.23'];
const slugs: readonly TechnologySlug[] = [
  'salla',
  'zid',
  'youcan',
  'storeep',
  'shopify',
  'woocommerce',
  'opencart',
  ...installments,
  'moyasar',
  'hyperpay',
  'webengage',
];

function readSource(text: string) {
  return text.toLowerCase().replaceAll('&quot;', '"').replaceAll('&#34;', '"').replaceAll('\\', '');
}

function readPolicy({ headers }: Pick<Page, 'headers'>) {
  return [headers['content-security-policy'], headers['content-security-policy-report-only']]
    .flat()
    .join(' ')
    .toLowerCase();
}

function readPaymentMethods(source: string) {
  const list = /"payments" ?: ?\[([^[\]{}]{0,2000})\]/.exec(source)?.[1];
  return list?.split(',').map((method) => method.trim().replaceAll('"', ''));
}

function findInstallments(source: string, isSalla: boolean) {
  const payments = isSalla ? readPaymentMethods(source) : undefined;
  const isNamed = (slug: string) =>
    payments === undefined
      ? source.includes(`${slug}_installment`)
      : payments.includes(`${slug}_installment`);
  return { isRead: payments !== undefined, named: installments.filter(isNamed) };
}

export function detectTechnologies(page: Pick<Page, 'headers' | 'text'>): {
  technologies: TechnologySlug[];
  missingTechnologies: TechnologySlug[];
} {
  const source = readSource(page.text);
  const policy = readPolicy(page);
  const isSeen = (slug: TechnologySlug) => {
    const { page: inPage, policy: inPolicy = [] } = clues[slug];
    return (
      inPage.some((clue) => source.includes(clue)) || inPolicy.some((clue) => policy.includes(clue))
    );
  };
  const { isRead, named } = findInstallments(source, isSeen('salla'));
  const technologies = slugs.filter((slug) => isSeen(slug) || named.some((name) => name === slug));
  return {
    technologies,
    missingTechnologies: isRead ? installments.filter((slug) => !technologies.includes(slug)) : [],
  };
}

export function detectByAddress(addresses: readonly string[]): TechnologySlug[] {
  return addresses.some((address) => sallaAddresses.includes(address)) ? ['salla'] : [];
}
