import { createLeadKeyIndex, isBlank, leadKeys } from '@swift-wing/shared';
import type { LeadField, LeadKey, Withdrawal } from '@swift-wing/shared';

export type ImportRow = {
  lineNumber: number;
  cells: readonly string[];
  summary: string;
  original: readonly string[];
  dateProblem?: 'refused' | 'unanswered' | 'unread' | undefined;
  withdrawal?: Withdrawal | undefined;
};

export type ImportRejection = Omit<ImportRow, 'cells' | 'dateProblem' | 'withdrawal'> & {
  reason: string;
};
export type PersonLines = { row: ImportRow; keys: readonly LeadKey[]; lines: ImportRow[] };

function readRowKeys({ cells }: ImportRow, fields: readonly (LeadField | null)[]) {
  return leadKeys(
    Object.fromEntries(
      fields.flatMap((field, index) => {
        const value = cells[index] ?? '';
        return field === null || isBlank(value) ? [] : [[field, value]];
      }),
    ),
  );
}

export function rejectRow(
  { lineNumber, summary, original }: ImportRow,
  reason: string,
): ImportRejection {
  return { lineNumber, summary, original, reason };
}

export function chooseImportRows<Lead extends { keys: readonly LeadKey[] }>(
  rows: readonly ImportRow[],
  { fields, knownLeads }: { fields: readonly (LeadField | null)[]; knownLeads: readonly Lead[] },
) {
  const inList = createLeadKeyIndex<Lead>();
  for (const lead of knownLeads) {
    inList.add(lead, lead.keys);
  }
  const inFile = createLeadKeyIndex<PersonLines>();
  const accepted: PersonLines[] = [];
  const known = new Map<Lead, ImportRow[]>();

  for (const row of rows) {
    const keys = readRowKeys(row, fields);
    const samePerson = inFile.find(keys);
    const lead = samePerson === undefined ? inList.find(keys) : undefined;
    if (samePerson !== undefined) {
      samePerson.lines.push(row);
    } else if (lead === undefined) {
      const person = { row, keys, lines: [row] };
      inFile.add(person, keys);
      accepted.push(person);
    } else {
      const lines = known.get(lead) ?? [];
      lines.push(row);
      known.set(lead, lines);
    }
  }
  return { accepted, known: [...known].map(([lead, lines]) => ({ lead, lines })) };
}
