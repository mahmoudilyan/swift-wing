import { creditStepMicros } from '@swift-wing/shared';
import type { Lead, LeadCell } from '@swift-wing/shared';

export const idOf = (kind: number, index: number) =>
  `0193b4c0-000${kind}-7000-8000-${String(index).padStart(12, '0')}`;

type CellWords = 'looking' | 'none' | 'queued' | 'timeout' | `=${string}`;

type Person = readonly [
  name: string,
  company: string,
  title: string,
  email: CellWords,
  phone: CellWords,
  tenthsOfCredit: number | null,
];

const people: readonly Person[] = [
  [
    'Judith Whitlock',
    'Alder & Rowe',
    'VP of Operations',
    '=j.whitlock@alderrowe.com',
    '=+1 617 555 0142',
    19,
  ],
  [
    'Sanaa Rahimi',
    'Fennimore Clinics',
    'Director of Operations',
    '=sanaa@fennimore.health',
    '=+1 503 555 0117',
    2,
  ],
  ['Oriol Casals', 'Port Vell Marine', 'Head of Logistics', 'none', 'none', 24],
  [
    'Tunde Abara',
    'Cinderpark',
    'Chief Operating Officer',
    '=t.abara@cinderpark.com',
    '=+44 7700 900318',
    10,
  ],
  [
    'Ruth Okafor',
    'Osprey Tile',
    'Operations Manager',
    '=ruth@ospreytile.co',
    '=+1 404 555 0163',
    10,
  ],
  [
    'Erik Lind',
    'Lindqvist Foods',
    'Supply Chain Director',
    '=e.lind@lindqvistfoods.se',
    '=+46 70 174 06 21',
    16,
  ],
  [
    'Priya Nair',
    'Harrow Street Gym',
    'General Manager',
    '=priya@harrowstreet.fit',
    '=+44 20 7946 0482',
    2,
  ],
  ['Dominic Farrell', 'Brightwater Cold', 'VP of Supply Chain', 'timeout', '=+1 206 555 0188', 7],
  [
    'Gareth Pugh',
    'Merrow Textiles',
    'Factory Manager',
    '=g.pugh@merrowtextiles.co.uk',
    '=+44 161 496 0274',
    24,
  ],
  [
    'Lucía Benítez',
    'Casa Olmo Furniture',
    'Head of Fulfilment',
    '=lucia.benitez@casaolmo.com',
    'none',
    19,
  ],
  [
    'Andre Broussard',
    'Pelican Freight',
    'Director of Warehousing',
    '=abroussard@pelicanfreight.com',
    'timeout',
    7,
  ],
  [
    'Megan Tilley',
    'Sable Creek Brewing',
    'Chief Operating Officer',
    '=megan@sablecreek.beer',
    '=+1 720 555 0109',
    16,
  ],
  [
    'Jens Petersen',
    'Nordkai Werft',
    'Head of Production',
    '=j.petersen@nordkai-werft.de',
    '=+49 30 23125 046',
    10,
  ],
  [
    'Nadia Haddad',
    'Quillon Pharma',
    'VP of Manufacturing',
    '=n.haddad@quillonpharma.com',
    'looking',
    10,
  ],
  [
    'Cian Gallagher',
    'Ardmore Paper',
    'Plant Manager',
    '=c.gallagher@ardmorepaper.ie',
    'looking',
    2,
  ],
  ['Hannah Vogel', 'Tessellate Homes', 'Director of Procurement', 'looking', 'timeout', 5],
  ['Mathieu Gagnon', 'Yarrow & Pine', 'Operations Lead', 'looking', 'looking', 1],
  ['Isabel Duarte', 'Corvane Motors', 'Head of Assembly', 'looking', 'queued', null],
  ['Samuel Adeyemi', 'Bexley Medical', 'Logistics Manager', 'queued', 'queued', null],
  ['Tereza Novotná', 'Morava Glassworks', 'VP of Operations', 'queued', 'queued', null],
  ['Owen Marsh', 'Fairlead Shipping', 'Fleet Operations Director', 'queued', 'queued', null],
  ['Solène Girard', 'Atelier Varenne', 'Production Manager', 'queued', 'queued', null],
];

const noCell = { reason: null, tryNumber: null, isTyped: false } as const;

function makeCell(words: CellWords): LeadCell {
  switch (words) {
    case 'looking':
      return { ...noCell, status: 'looking_up' };
    case 'none':
      return { ...noCell, status: 'no_match' };
    case 'queued':
      return { ...noCell, status: 'queued' };
    case 'timeout':
      return { ...noCell, status: 'failed', reason: 'timed_out' };
    default:
      return { ...noCell, status: 'found' };
  }
}

const readValue = (words: CellWords) => (words.startsWith('=') ? words.slice(1) : '');

function makeLead(index: number): Lead {
  const [name, company, title, email, phone, tenthsOfCredit] = people[index] ?? [
    `Lead ${index + 1}`,
    'Alder & Rowe',
    'Buyer',
    'queued',
    'queued',
    null,
  ];
  return {
    id: idOf(1, index + 1),
    number: index + 1,
    values: {
      1: name,
      2: company,
      3: title,
      ...(email.startsWith('=') ? { 4: readValue(email) } : {}),
      ...(phone.startsWith('=') ? { 5: readValue(phone) } : {}),
    },
    cells: { 4: makeCell(email), 5: makeCell(phone) },
    costMicros: tenthsOfCredit === null ? null : tenthsOfCredit * creditStepMicros,
    latestSignal: null,
  };
}

export const leadCount = 120;
export const exampleLeads = Array.from({ length: leadCount }, (_, index) => makeLead(index));

export function changeCells(change: (cell: LeadCell, key: string) => LeadCell | null) {
  return exampleLeads.map((lead) => ({
    ...lead,
    cells: Object.fromEntries(
      Object.entries(lead.cells).flatMap(([key, cell]) => {
        const next = change(cell, key);
        return next === null ? [] : [[key, next]];
      }),
    ),
  }));
}
