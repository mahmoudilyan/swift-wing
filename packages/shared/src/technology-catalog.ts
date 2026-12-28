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
