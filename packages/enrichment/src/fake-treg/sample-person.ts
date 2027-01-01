import { createHash } from 'node:crypto';
import { foldCompany, foldText, readDomain, readLinkedinSlug } from '@swift-wing/shared';
import { z } from 'zod';
import {
  buildAddress,
  readSamplePhone,
  readSampleTitle,
  sampleCompanies,
  samplePeople,
} from './directory.ts';
import type { SamplePerson } from './directory.ts';
import type { Parameters } from './endpoints.ts';

export type FoundSample = Pick<SamplePerson, 'name' | 'title' | 'email' | 'phone' | 'slug'> & {
  key: string;
  companyName: string;
  domain: string;
};

const unknownPersonDomain = 'sample.example';

const peopleBySlug = new Map(samplePeople.map((person) => [person.slug, person]));
const peopleByNameAndCompany = new Map(
  samplePeople.flatMap((person) =>
    [person.company.domain, foldCompany(person.company.name)].map((company) => [
      `${foldText(person.name)}|${company}`,
      person,
    ]),
  ),
);
const companiesByName = new Map(
  sampleCompanies.map((company) => [foldCompany(company.name), company]),
);
const companiesByDomain = new Map(sampleCompanies.map((company) => [company.domain, company]));

export function readBytes(value: string) {
  return createHash('sha256').update(value).digest();
}

export function readParameter(parameters: Parameters, ...names: string[]) {
  return names.map((name) => parameters[name]).find((value) => typeof value === 'string');
}

const domainParameters = ['domain', 'company_url', 'query', 'keyword', 'company', 'website', 'key'];
const nestedSchema = z.union([
  z
    .object({ company_url: z.object({ include: z.tuple([z.string()]) }) })
    .transform(({ company_url }) => company_url.include[0]),
  z
    .object({ where: z.object({ company: z.object({ domain: z.string() }) }) })
    .transform(({ where }) => where.company.domain),
]);

function readNestedDomain(parameters: Parameters) {
  return nestedSchema.safeParse(parameters).data ?? '';
}

export function readAskedDomain(parameters: Parameters) {
  const email = readParameter(parameters, 'email');
  return email === undefined
    ? readDomain(readParameter(parameters, ...domainParameters) ?? readNestedDomain(parameters))
    : email.split('@').at(-1)?.toLowerCase();
}

export function findSampleCompany(company: string) {
  const known = companiesByName.get(foldCompany(company)) ?? companiesByDomain.get(company);
  const domain = `${foldCompany(company)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)}.example`;
  return {
    name: known?.name ?? company,
    domain: known?.domain ?? (domain === '.example' ? unknownPersonDomain : domain),
  };
}

function readName(parameters: Parameters, slug: string | undefined) {
  const first = readParameter(parameters, 'first_name');
  const last = readParameter(parameters, 'last_name');
  const name = readParameter(parameters, 'name', 'full_name', 'fullName');
  if (first !== undefined && last !== undefined) {
    return `${first} ${last}`;
  }
  return name ?? readNameOfSlug(slug ?? '');
}

function readNameOfSlug(slug: string) {
  const words = foldText(slug)
    .split(' ')
    .filter((word) => /^\p{L}+$/u.test(word))
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1));
  return words.length > 1 ? words.slice(0, 3).join(' ') : `${words[0] ?? 'Alex'} Sample`;
}

function describe(person: SamplePerson): FoundSample {
  const { company, email, name, phone, slug, title } = person;
  return {
    key: slug,
    slug,
    name,
    title,
    email,
    phone,
    companyName: company.name,
    domain: company.domain,
  };
}

function invent(
  name: string,
  slug: string | undefined,
  asked: { domain?: string; company?: string },
) {
  const { company = '', domain = '' } = asked;
  const key = slug ?? `${foldText(name)}|${domain === '' ? foldCompany(company) : domain}`;
  const number = readBytes(key).readUInt16BE(0);
  const sampleDomain = domain.endsWith('.example') ? domain : unknownPersonDomain;
  return {
    key,
    slug: slug ?? `sample-${foldText(name).replaceAll(' ', '-')}`,
    name,
    title: readSampleTitle(number),
    email: buildAddress(name, sampleDomain),
    phone: readSamplePhone(number),
    companyName: company === '' ? 'Sample Company' : company,
    domain: sampleDomain,
  };
}

export function findSamplePerson(parameters: Parameters): FoundSample {
  const slug =
    readParameter(parameters, 'linkedin_public_identifier') ??
    readLinkedinSlug(
      readParameter(
        parameters,
        'linkedin',
        'linkedin_url',
        'person_linkedin_url',
        'linkedinStandardProfileURL',
      ) ?? '',
    );
  const name = readName(parameters, slug);
  const domain = readAskedDomain(parameters);
  const company = readParameter(parameters, 'organization_name');
  const known =
    slug === undefined
      ? [domain, foldCompany(company ?? '')]
          .map((place) => peopleByNameAndCompany.get(`${foldText(name)}|${place ?? ''}`))
          .find((person) => person !== undefined)
      : peopleBySlug.get(slug);
  return known === undefined
    ? invent(name, slug, {
        ...(domain === undefined ? {} : { domain }),
        ...(company === undefined ? {} : { company }),
      })
    : describe(known);
}
