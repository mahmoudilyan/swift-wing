import type { FoundPerson } from '@swift-wing/shared';

export type ExampleLead = { name: string; company: string; jobTitle: string; phone: string };

const firstNames =
  'Ada Bruno Clara Dario Elena Farid Greta Hugo Irene Jonas Kaya Leon Mira Nils Olga Pavel Rosa Samir Tilda Viktor'.split(
    ' ',
  );
const lastNames =
  'Albrecht Bergman Castell Dorn Ekholm Farkas Gallo Hartig Ibsen Jansen Keller Lindqvist Moretti Novak Olsen Petrov Quist Rossi Sandoval Thorne Ullmann Vance Weiss Yildirim Zeller'.split(
    ' ',
  );
const starts = 'Aster Birch Cobalt Delta Ember Fjord Granite Harbor Indigo Juniper'.split(' ');
const ends = 'Analytics Cargo Dental Foods Freight Glass Marine Medical Packaging Tools'.split(' ');

function pick(words: readonly string[], index: number) {
  return words[index % words.length] ?? '';
}

export function nameExample(index: number) {
  const block = Math.floor(index / (firstNames.length * lastNames.length));
  return {
    name: `${pick(firstNames, index)} ${pick(lastNames, Math.floor(index / firstNames.length))}`,
    company: `${pick(starts, index * 7 + block)} ${pick(ends, index * 3 + block)} ${String(block + 1)}`,
  };
}

export const operationsLeaders: readonly (readonly [string, string, string])[] = [
  ['Sanaa Rahimi', 'Director of Operations', 'Fennimore Clinics'],
  ['Tunde Abara', 'Chief Operating Officer', 'Cinderpark'],
  ['Erik Lind', 'Supply Chain Director', 'Lindqvist Foods'],
  ['Lucía Benítez', 'Head of Fulfilment', 'Casa Olmo Furniture'],
  ['Andre Broussard', 'Director of Warehousing', 'Pelican Freight'],
  ['Megan Tilley', 'Chief Operating Officer', 'Sable Creek Brewing'],
  ['Jens Petersen', 'Head of Production', 'Nordkai Werft'],
  ['Farah Siddiqui', 'Head of Procurement', 'Portside Cold Chain'],
  ['Owen Castell', 'Director of Purchasing', 'Brackwater Freight'],
  ['Ingrid Solheim', 'Chief Buyer', 'Fjordline Cargo'],
];

type ExampleOptions = {
  count: number;
  from: number;
  titleAt: (index: number) => string;
  hasPhone?: (index: number) => boolean;
};

export function createLeads({
  count,
  from,
  hasPhone = () => false,
  titleAt,
}: ExampleOptions): ExampleLead[] {
  return Array.from({ length: count }, (_, index) => ({
    ...nameExample(from + index),
    jobTitle: titleAt(index),
    phone: hasPhone(index) ? `+44 20 7946 ${String(index).padStart(4, '0')}` : '',
  }));
}

export function toPerson({ company, jobTitle, name }: ExampleLead): FoundPerson {
  return {
    name,
    jobTitle,
    company,
    linkedinUrl: '',
    industry: 'Logistics',
    companySize: '201-500',
  };
}

export function shareOut(total: number, count: number) {
  const share = Math.floor(total / count);
  return Array.from({ length: count }, (_, index) =>
    index === 0 ? total - share * (count - 1) : share,
  );
}
