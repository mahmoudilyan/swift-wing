import { createLeadKeyIndex, isBlank, leadKeys } from '@swift-wing/shared';
import type { LeadField, LeadKey } from '@swift-wing/shared';

export type ImportRow = {
  lineNumber: number;
  cells: readonly string[];
  summary: string;
  original: readonly string[];
  isDateUnread?: boolean;
};

export type ImportRejection = Omit<ImportRow, 'cells' | 'isDateUnread'> & { reason: string };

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
  const inFile = createLeadKeyIndex<number>();
  const accepted: ImportRow[] = [];
  const known: { row: ImportRow; lead: Lead }[] = [];
  const repeated: ImportRejection[] = [];

  for (const row of rows) {
    const keys = readRowKeys(row, fields);
    const sameLine = inFile.find(keys);
    const lead = sameLine === undefined ? inList.find(keys) : undefined;
    if (sameLine !== undefined) {
      repeated.push(rejectRow(row, `Same person as line ${String(sameLine)}`));
    } else if (lead === undefined) {
      inFile.add(row.lineNumber, keys);
      accepted.push(row);
    } else {
      known.push({ row, lead });
    }
  }
  return { accepted, known, repeated };
}
