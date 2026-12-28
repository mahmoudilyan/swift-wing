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

type TechnologyEntry = {
  slug: string;
  name: string;
  arabicName: string | null;
  category: TechnologyCategory;
  searchTerms: readonly string[];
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
    isPopularInMena: true,
    homeCountries: ['SA'],
  },
  {
    slug: 'zid',
    name: 'Zid',
    arabicName: 'زد',
    category: 'store',
    searchTerms: ['media.zid.store'],
    isPopularInMena: true,
    homeCountries: ['SA'],
  },
  {
    slug: 'youcan',
    name: 'YouCan',
    arabicName: null,
    category: 'store',
    searchTerms: ['cdn.youcan.shop'],
    isPopularInMena: true,
    homeCountries: ['MA'],
  },
  {
    slug: 'shopify',
    name: 'Shopify',
    arabicName: null,
    category: 'store',
    searchTerms: ['cdn.shopify.com'],
    isPopularInMena: true,
    homeCountries: [],
  },
  {
    slug: 'woocommerce',
    name: 'WooCommerce',
    arabicName: 'ووكومرس',
    category: 'store',
    searchTerms: ['wp-content/plugins/woocommerce/'],
    isPopularInMena: true,
    homeCountries: [],
  },
  {
    slug: 'opencart',
    name: 'OpenCart',
    arabicName: null,
    category: 'store',
    searchTerms: ['catalog/view/theme'],
    isPopularInMena: false,
    homeCountries: [],
  },
  {
    slug: 'tabby',
    name: 'Tabby',
    arabicName: 'تابي',
    category: 'installments',
    searchTerms: ['tabby_installment'],
    isPopularInMena: true,
    homeCountries: ['SA', 'AE'],
  },
  {
    slug: 'tamara',
    name: 'Tamara',
    arabicName: 'تمارا',
    category: 'installments',
    searchTerms: ['cdn.tamara.co'],
    isPopularInMena: true,
    homeCountries: ['SA', 'AE'],
  },
  {
    slug: 'mispay',
    name: 'MISPay',
    arabicName: 'إم آي إس باي',
    category: 'installments',
    searchTerms: ['mispay_installment'],
    isPopularInMena: true,
    homeCountries: ['SA'],
  },
  {
    slug: 'moyasar',
    name: 'Moyasar',
    arabicName: 'ميسر',
    category: 'payment',
    searchTerms: ['cdn.moyasar.com'],
    isPopularInMena: true,
    homeCountries: ['SA'],
  },
  {
    slug: 'hyperpay',
    name: 'HyperPay',
    arabicName: 'هايبرباي',
    category: 'payment',
    searchTerms: ['oppwa.com'],
    isPopularInMena: true,
    homeCountries: [],
  },
  {
    slug: 'webengage',
    name: 'WebEngage',
    arabicName: null,
    category: 'marketing',
    searchTerms: ['widgets.ksa.webengage.com'],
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
