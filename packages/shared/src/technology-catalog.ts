import { z } from 'zod';
import { countries } from './countries.ts';

export const technologyCategories = [
  'store',
  'payment',
  'installments',
  'messaging',
  'shipping',
  'marketing',
  'analytics',
  'booking',
  'support',
] as const;
export type TechnologyCategory = (typeof technologyCategories)[number];

export const technologyCategoryLabels: Record<TechnologyCategory, string> = {
  store: 'Online stores',
  payment: 'Payments',
  installments: 'Pay in installments',
  messaging: 'Messaging',
  shipping: 'Shipping',
  marketing: 'Marketing',
  analytics: 'Analytics',
  booking: 'Booking',
  support: 'Support',
};

export type TechnologySearchMode = 'entry' | 'strict_entry';

type TechnologyEntry = {
  slug: string;
  name: string;
  arabicName: string | null;
  category: TechnologyCategory;
  searchTerms: readonly string[];
  searchMode: TechnologySearchMode;
  revealedByPlatforms: readonly string[];
  isPopularInMena: boolean;
  homeCountries: readonly string[];
};

const catalog = [
  {
    slug: 'salla',
    name: 'Salla',
    arabicName: 'سلة',
    category: 'store',
    searchTerms: ['cdn.salla.network'],
    searchMode: 'entry',
    revealedByPlatforms: [],
    isPopularInMena: true,
    homeCountries: ['SA'],
  },
  {
    slug: 'zid',
    name: 'Zid',
    arabicName: 'زد',
    category: 'store',
    searchTerms: ['media.zid.store'],
    searchMode: 'entry',
    revealedByPlatforms: [],
    isPopularInMena: true,
    homeCountries: ['SA'],
  },
  {
    slug: 'youcan',
    name: 'YouCan',
    arabicName: null,
    category: 'store',
    searchTerms: ['cdn.youcan.shop'],
    searchMode: 'entry',
    revealedByPlatforms: [],
    isPopularInMena: true,
    homeCountries: ['MA'],
  },
  {
    slug: 'storeep',
    name: 'Storeep',
    arabicName: null,
    category: 'store',
    searchTerms: ['cdn.storeep.com'],
    searchMode: 'entry',
    revealedByPlatforms: [],
    isPopularInMena: true,
    homeCountries: [],
  },
  {
    slug: 'shopify',
    name: 'Shopify',
    arabicName: null,
    category: 'store',
    searchTerms: ['cdn.shopify.com'],
    searchMode: 'entry',
    revealedByPlatforms: [],
    isPopularInMena: true,
    homeCountries: [],
  },
  {
    slug: 'woocommerce',
    name: 'WooCommerce',
    arabicName: 'ووكومرس',
    category: 'store',
    searchTerms: ['wp-content/plugins/woocommerce/'],
    searchMode: 'strict_entry',
    revealedByPlatforms: [],
    isPopularInMena: true,
    homeCountries: [],
  },
  {
    slug: 'opencart',
    name: 'OpenCart',
    arabicName: null,
    category: 'store',
    searchTerms: ['catalog/view/theme'],
    searchMode: 'strict_entry',
    revealedByPlatforms: [],
    isPopularInMena: false,
    homeCountries: [],
  },
  {
    slug: 'tabby',
    name: 'Tabby',
    arabicName: 'تابي',
    category: 'installments',
    searchTerms: ['tabby_installment'],
    searchMode: 'entry',
    revealedByPlatforms: ['salla'],
    isPopularInMena: true,
    homeCountries: ['SA', 'AE'],
  },
  {
    slug: 'tamara',
    name: 'Tamara',
    arabicName: 'تمارا',
    category: 'installments',
    searchTerms: ['cdn.tamara.co'],
    searchMode: 'entry',
    revealedByPlatforms: ['salla'],
    isPopularInMena: true,
    homeCountries: ['SA', 'AE'],
  },
  {
    slug: 'mispay',
    name: 'MISPay',
    arabicName: 'إم آي إس باي',
    category: 'installments',
    searchTerms: ['mispay_installment'],
    searchMode: 'entry',
    revealedByPlatforms: ['salla'],
    isPopularInMena: true,
    homeCountries: ['SA'],
  },
  {
    slug: 'moyasar',
    name: 'Moyasar',
    arabicName: 'ميسر',
    category: 'payment',
    searchTerms: ['cdn.moyasar.com'],
    searchMode: 'entry',
    revealedByPlatforms: [],
    isPopularInMena: true,
    homeCountries: ['SA'],
  },
  {
    slug: 'hyperpay',
    name: 'HyperPay',
    arabicName: 'هايبرباي',
    category: 'payment',
    searchTerms: ['oppwa.com'],
    searchMode: 'entry',
    revealedByPlatforms: [],
    isPopularInMena: true,
    homeCountries: [],
  },
  {
    slug: 'webengage',
    name: 'WebEngage',
    arabicName: null,
    category: 'marketing',
    searchTerms: ['widgets.ksa.webengage.com'],
    searchMode: 'entry',
    revealedByPlatforms: [],
    isPopularInMena: false,
    homeCountries: ['SA'],
  },
] as const satisfies readonly TechnologyEntry[];

export type TechnologySlug = (typeof catalog)[number]['slug'];
export type Technology = Omit<TechnologyEntry, 'slug'> & { slug: TechnologySlug };

export const technologies: readonly Technology[] = catalog;
export const technologySlugs = technologies.map(({ slug }) => slug);
export const technologySchema = z.enum(technologySlugs);

export function findTechnology(slug: string) {
  return technologies.find((technology) => technology.slug === slug);
}

export function findTechnologyName(slug: string) {
  return findTechnology(slug)?.name ?? slug;
}

export function listRuledOutTechnologies({
  match,
  technologies: chosen,
}: {
  match: 'all' | 'any';
  technologies: readonly string[];
}): TechnologySlug[] {
  return technologies
    .filter(({ slug, revealedByPlatforms }) => {
      const reveals = (platform: string) => revealedByPlatforms.includes(platform);
      const isRevealed = match === 'all' ? chosen.some(reveals) : chosen.every(reveals);
      return isRevealed && chosen.length > 0 && !chosen.includes(slug);
    })
    .map(({ slug }) => slug);
}

export const gulfCountries = ['SA', 'AE', 'KW', 'QA', 'BH', 'OM'] as const;

const menaCodes = new Set<string>([
  ...gulfCountries,
  'DZ',
  'EG',
  'IQ',
  'JO',
  'LB',
  'LY',
  'MA',
  'PS',
  'SD',
  'SY',
  'TN',
  'YE',
]);
export const menaCountries: readonly string[] = countries.flatMap(({ code }) =>
  menaCodes.has(code) ? [code] : [],
);
