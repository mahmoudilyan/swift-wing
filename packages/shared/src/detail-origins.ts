import type { LeadField } from './lead-fields.ts';

export const originFields = [
  'name',
  'country',
  'work_email',
  'phone',
] as const satisfies readonly LeadField[];
export type OriginField = (typeof originFields)[number];

export type StoreOrigin = 'store_catalog' | 'store_website';
export type DetailOrigins = Partial<Record<OriginField, string>>;

export const peopleSearchOrigin = 'people_search';
export const unknownOrigin = 'unknown';
