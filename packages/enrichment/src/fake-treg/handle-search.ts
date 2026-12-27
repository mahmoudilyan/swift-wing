import { z } from 'zod';
import type { ProviderAnswer } from './answers.ts';
import { samplePeople } from './directory.ts';
import type { SamplePerson } from './directory.ts';
import type { Parameters, SearchId } from './endpoints.ts';

const names = z.array(z.string()).optional();
const filtersSchema = z.strictObject({
  jobTitles: names,
  jobTitlesExclude: names,
  countries: names,
  industries: names,
  industriesExclude: names,
  technologies: names,
  technologiesExclude: names,
  companyDomains: names,
  customEmployeeRange: z.strictObject({ min: z.number(), max: z.number() }).partial().optional(),
});
const requestSchema = z.object({
  filters: filtersSchema,
  pagination: z
    .strictObject({ page: z.number().int().min(1), limit: z.number().int().min(1).max(50) })
    .default({ page: 1, limit: 50 }),
});
type Filters = z.output<typeof filtersSchema>;

const sizeBands = [
  [10, '1-10'],
  [50, '11-50'],
  [200, '51-200'],
  [500, '201-500'],
  [1000, '501-1000'],
  [5000, '1001-5000'],
  [10_000, '5001-10000'],
] as const;

function isTitled({ title }: SamplePerson, value: string) {
  return title.toLowerCase().includes(value.toLowerCase());
}

function isInIndustry({ company }: SamplePerson, value: string) {
  return company.industry === value;
}

function usesTechnology({ company }: SamplePerson, value: string) {
  return company.technologies.some((name) => name.toLowerCase() === value.toLowerCase());
}

function matches(person: SamplePerson, filters: Filters) {
  const { company, country } = person;
  const { min = 0, max = Infinity } = filters.customEmployeeRange ?? {};
  const isWanted = (
    values: readonly string[] | undefined,
    test: (person: SamplePerson, value: string) => boolean,
  ) => values?.some((value) => test(person, value)) !== false;
  const isExcluded = (
    values: readonly string[] | undefined,
    test: (person: SamplePerson, value: string) => boolean,
  ) => values?.some((value) => test(person, value)) === true;
  return [
    isWanted(filters.jobTitles, isTitled),
    !isExcluded(filters.jobTitlesExclude, isTitled),
    isWanted(filters.countries, (_, value) => [country, company.country].includes(value)),
    isWanted(filters.industries, isInIndustry),
    !isExcluded(filters.industriesExclude, isInIndustry),
    isWanted(filters.technologies, usesTechnology),
    !isExcluded(filters.technologiesExclude, usesTechnology),
    isWanted(filters.companyDomains, (_, value) => company.domain === value),
    company.size >= min && company.size <= max,
  ].every(Boolean);
}

function toLead({ company, name, slug, title }: SamplePerson) {
  const [firstName, lastName] = name.split(' ');
  return {
    id: slug,
    fullName: name,
    firstName,
    lastName,
    title,
    companyName: company.name,
    email: null,
    linkedinUrl: `https://www.linkedin.com/in/${slug}`,
    companySize: sizeBands.find(([largest]) => company.size <= largest)?.[1] ?? '10001+',
    industry: company.industry,
    isUnlocked: false,
  };
}

export function answerSearch(endpointId: SearchId, parameters: Parameters): ProviderAnswer | null {
  const request = requestSchema.safeParse(parameters);
  if (!request.success) {
    return null;
  }
  const { filters, pagination } = request.data;
  const { limit, page } = pagination;
  const found = samplePeople.filter((person) => matches(person, filters));
  const total = found.length;
  const body =
    endpointId === 'dropleads.people.search.count'
      ? { success: true, count: total }
      : {
          success: true,
          data: {
            leads: found
              .slice((page - 1) * limit, page * limit)
              .filter(({ hasOptedOut }) => !hasOptedOut)
              .map(toLead),
            total,
          },
          pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
        };
  return { status: 200, body, costMicros: 0, isMiss: false };
}
