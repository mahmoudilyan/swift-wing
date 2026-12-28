const badLines: Record<number, readonly string[]> = {
  17: ['Paula Reinholt', 'Stennis Glass', 'stennis.example', 'Buyer', 'Northgate', ''],
  41: ['', 'Halvorsen Marine', '', '', '', ''],
  87: ['Yusuf Demirel', '', '', '', '', ''],
  203: ['Paula Reinholt', 'Stennis Glass', '', '', '', ''],
  266: ['Colm Devane', '', 'colmdevane', '', '', ''],
};

const firstLine = [
  'Marisol Etcheverry',
  'Vantcraft Tools',
  'vantcraft.com',
  'Head of Operations',
  'Northgate',
  '"Met in Lyon, wants pricing"',
];

function writeLine(line: number) {
  if (line === 2) {
    return firstLine;
  }
  const number = String(line);
  return (
    badLines[line] ?? [
      `Partner ${number}`,
      `Company ${number}`,
      `company-${number}.example`,
      'Buyer',
      'Northgate',
      '',
    ]
  );
}

const header = ['full_name', 'company', 'website', 'role', 'partner', 'notes'];

export const partnerReferrals = [
  header,
  ...Array.from({ length: 318 }, (_line, index) => writeLine(index + 2)),
]
  .map((cells) => cells.join(','))
  .join('\n');

export function csvFile(name: string, text: string) {
  return { name, mimeType: 'text/csv', buffer: Buffer.from(text) };
}
