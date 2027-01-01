import {
  companyQuerySchema,
  countries,
  findTechnology,
  gulfCountries,
  listRuledOutTechnologies,
  maximumNameLength,
  maximumSearchedCountries,
  maximumSearchedTechnologies,
  menaCountries,
  technologySchema,
} from '@swift-wing/shared';
import type { CompanyQuery, TechnologySlug } from '@swift-wing/shared';

export type CompanyForm = Omit<CompanyQuery, 'includeUnknownCountry'> & {
  includesUnknown: boolean | undefined;
  leaveOutKnown: boolean;
  leaveOutDoNotContact: boolean;
  name: string | undefined;
  typedAmount: number | null | undefined;
};

export const regions = [
  { name: 'Gulf', words: 'the Gulf', codes: gulfCountries },
  { name: 'MENA', words: 'the Middle East and North Africa', codes: menaCountries },
] as const;

const countryNames = new Map(countries.map(({ code, name }) => [code, name]));
const namedAtMost = 3;
const list = new Intl.ListFormat('en-GB', { type: 'conjunction' });
const either = new Intl.ListFormat('en-GB', { type: 'disjunction' });

function splitParameter(parameters: URLSearchParams, name: string) {
  return (parameters.get(name) ?? '').split(',').map((part) => part.trim().toLowerCase());
}

function readCodes(text: string): readonly string[] {
  const region = regions.find(({ name }) => name.toLowerCase() === text);
  const code = text.toUpperCase();
  return region?.codes ?? (countryNames.has(code) ? [code] : []);
}

function readTechnology(text: string): TechnologySlug[] {
  const { data } = technologySchema.safeParse(text);
  return data === undefined ? [] : [data];
}

export function startCompanyForm(parameters: URLSearchParams): CompanyForm {
  const technologies = splitParameter(parameters, 'technologies').flatMap(readTechnology);
  const codes = splitParameter(parameters, 'countries').flatMap(readCodes);
  return {
    technologies: [...new Set(technologies)].slice(0, maximumSearchedTechnologies),
    match: 'any',
    without: [],
    countries: [...new Set(codes)].slice(0, maximumSearchedCountries),
    includesUnknown: undefined,
    seenWithinDays: 180,
    contact: 'any',
    needsProducts: false,
    leaveOutKnown: true,
    leaveOutDoNotContact: true,
    name: undefined,
    typedAmount: undefined,
  };
}

export function changeCompanyForm(form: CompanyForm, part: Partial<CompanyForm>): CompanyForm {
  const changed = { ...form, ...part };
  const allowed = listRuledOutTechnologies(changed);
  return { ...changed, without: changed.without.filter((slug) => allowed.includes(slug)) };
}

function isAtHome({ countries: chosen, technologies }: CompanyForm) {
  return technologies.every((slug) =>
    findTechnology(slug)?.homeCountries.some((code) => chosen.includes(code)),
  );
}

export function includesUnknownCountry(form: CompanyForm) {
  return form.countries.length === 0 || (form.includesUnknown ?? isAtHome(form));
}

export function readCompanyQuery(form: CompanyForm): CompanyQuery | null {
  const includeUnknownCountry = includesUnknownCountry(form);
  return companyQuerySchema.safeParse({ ...form, includeUnknownCountry }).data ?? null;
}

export function nameTechnologies(slugs: readonly string[]) {
  return list.format(slugs.map((slug) => findTechnology(slug)?.name ?? slug));
}

export function isOnlyStores(slugs: readonly string[]) {
  return slugs.every((slug) => findTechnology(slug)?.category === 'store');
}

export function describePlace(codes: readonly string[]) {
  const region = regions.find(
    (candidate) =>
      candidate.codes.length === codes.length &&
      candidate.codes.every((code) => codes.includes(code)),
  );
  if (region !== undefined) {
    return region.words;
  }
  return codes.length > namedAtMost
    ? `${String(codes.length)} countries`
    : list.format(codes.map((code) => countryNames.get(code) ?? code));
}

export function nameAnyTechnology(slugs: readonly string[]) {
  return either.format(slugs.map((slug) => nameTechnologies([slug])));
}

function nameFew(slugs: readonly string[], write: (slugs: readonly string[]) => string) {
  return slugs.length > namedAtMost ? `${String(slugs.length)} tools` : write(slugs);
}

export function suggestName({ countries: codes, technologies, without }: CompanyForm) {
  if (technologies.length === 0) {
    return '';
  }
  const tools = nameFew(technologies, nameTechnologies);
  const missing = without.length === 0 ? '' : ` without ${nameFew(without, nameAnyTechnology)}`;
  const subject = isOnlyStores(technologies) ? `Stores on ${tools}` : `Companies using ${tools}`;
  const place = codes.length === 0 ? '' : ` in ${describePlace(codes)}`;
  return `${subject}${missing}${place}`.slice(0, maximumNameLength);
}
