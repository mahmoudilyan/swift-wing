import { foldText } from '@swift-wing/shared';

export type SampleCompany = {
  name: string;
  domain: string;
  industry: string;
  country: string;
  technologies: readonly string[];
  size: number;
};
export type SamplePerson = {
  slug: string;
  name: string;
  title: string;
  email: string;
  phone: string;
  country: string;
  company: SampleCompany;
  hasOptedOut: boolean;
};

const words = (text: string) => text.split(' ');

const firstNames = words(
  'Ada Amir Anna Ben Bruno Carla Chen Clara Dana Daniel Elena Emil Farah Felix Grace Hanna Hugo Ines Ivan Jana Jonas Julia Karim Lara Leo Lina Marco Maya Nadia Noah Olga Omar Paula Priya Ravi Rosa Samir Sofia Tomas Yuki',
);
const lastNames = words(
  'Abbott Adler Bauer Becker Berg Bianchi Brandt Castro Cohen Costa Dietrich Dubois Eriksen Fischer Fontaine Garcia Gruber Haddad Hansen Hoffmann Ibrahim Jansen Kaplan Keller Khan Kowalski Lambert Larsen Lindgren Lopez Marino Meyer Moreau Nakamura Novak Olsen Patel Petrov Quinn Richter Romero Santos Schmidt Silva Tanaka Torres Vogel Wagner Weber Zimmermann',
);
const companyStarts = words(
  'Amber Birch Cedar Cobalt Copper Coral Falcon Granite Harbor Indigo Juniper Lantern Maple Meadow Northern Orchid Pioneer Quartz Silver Summit',
);
const companyEnds = words(
  'Analytics Foods Freight Instruments Interiors Labs Logistics Materials Packaging Systems',
);
const industries = [
  'computer software',
  'packaging & containers',
  'logistics & supply chain',
  'machinery',
  'food production',
  'medical devices',
  'financial services',
  'construction',
  'marketing & advertising',
  'renewables & environment',
  'retail',
  'chemicals',
] as const;
const countries = [
  'Germany',
  'United States',
  'United Kingdom',
  'France',
  'Netherlands',
  'Austria',
  'Switzerland',
  'Sweden',
  'Spain',
  'Canada',
] as const;
const technologies = [
  'SAP ERP',
  'Salesforce',
  'HubSpot',
  'Shopify',
  'Snowflake',
  'Microsoft Dynamics',
  'Oracle NetSuite',
  'Tableau',
  'Zendesk',
  'Workday',
  'Slack',
  'Jira',
] as const;
const titles = [
  'Head of Sales',
  'Sales Director',
  'Account Executive',
  'Sales Development Representative',
  'Head of Marketing',
  'Marketing Manager',
  'Content Manager',
  'Chief Executive Officer',
  'Chief Operating Officer',
  'Chief Financial Officer',
  'Head of Finance',
  'Financial Controller',
  'Head of Procurement',
  'Purchasing Manager',
  'Supply Chain Manager',
  'Logistics Manager',
  'Production Manager',
  'Plant Manager',
  'Quality Manager',
  'Head of Engineering',
  'Software Engineer',
  'IT Manager',
  'Human Resources Manager',
  'Customer Success Manager',
  'Warehouse Manager',
] as const;
const sizes = [5, 9, 24, 48, 75, 180, 240, 480, 650, 980, 1500, 4800, 6200, 9500, 12_000, 20_000];

const companyCount = 200;
const optedOut = new Set([17, 803, 1604]);

function pick<Item>(items: readonly Item[], index: number): Item {
  const item = items[index % items.length];
  if (item === undefined) {
    throw new Error('A sample word list is empty.');
  }
  return item;
}

function buildCompany(index: number): SampleCompany {
  const start = pick(companyStarts, index);
  const end = pick(companyEnds, Math.floor(index / companyStarts.length));
  return {
    name: `${start} ${end}`,
    domain: `${start}-${end}.example`.toLowerCase(),
    industry: pick(industries, index),
    country: pick(countries, index + Math.floor(index / 30)),
    technologies: technologies.filter(
      (_, position) => (position + index) % technologies.length <= index % 4,
    ),
    size: pick(sizes, index),
  };
}

export const sampleCompanies = Array.from({ length: companyCount }, (_, index) =>
  buildCompany(index),
);

export function readSamplePhone(index: number) {
  return `+1 202 555 01${String(index % 100).padStart(2, '0')}`;
}

export function readSampleTitle(index: number) {
  return pick(titles, index);
}

export function buildAddress(name: string, domain: string) {
  const parts = foldText(name)
    .split(' ')
    .map((word) => word.replace(/[^a-z0-9]/g, ''))
    .filter((word) => word !== '');
  const ends = [parts[0], parts.length > 1 ? parts.at(-1) : undefined];
  const local = ends.filter((part) => part !== undefined).join('.');
  return `${local === '' ? 'sample' : local}@${domain}`;
}

function buildPerson(index: number): SamplePerson {
  const name = `${pick(firstNames, index)} ${pick(lastNames, Math.floor(index / firstNames.length))}`;
  const company = pick(sampleCompanies, index * 7);
  return {
    slug: `sample-${index}-${name.toLowerCase().replace(' ', '-')}`,
    name,
    title: readSampleTitle(index + Math.floor(index / 25)),
    email: buildAddress(name, company.domain),
    phone: readSamplePhone(index),
    country: index % 5 === 0 ? pick(countries, index / 5) : company.country,
    company,
    hasOptedOut: optedOut.has(index),
  };
}

export const samplePeople = Array.from(
  { length: firstNames.length * lastNames.length },
  (_, index) => buildPerson(index),
);
