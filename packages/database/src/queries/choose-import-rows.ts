import { createLeadKeyIndex, isBlank, leadKeys, strongKeyKinds } from '@swift-wing/shared';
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
  row?: ImportRow;
};
export type ClearNo = { line: ImportRow; on: string | null };
export type FileLines = { lines: ImportRow[]; noes: ImportRow[] };
export type PersonLines = FileLines & { row: ImportRow; keys: readonly LeadKey[] };
type Keyed = FileLines & { keys: readonly LeadKey[] };
type ReadKeys = (row: ImportRow) => readonly LeadKey[];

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

export function readClearNo(line: ImportRow): ClearNo | undefined {
  return line.withdrawal === undefined ? undefined : { line, on: line.withdrawal.on };
}

export function chooseLastNo(one: ClearNo | undefined, other: ClearNo | undefined) {
  if (one === undefined || other === undefined) {
    return one ?? other;
  }
  return one.on !== null && (other.on === null || other.on > one.on) ? other : one;
}

const toStrongTexts = (keys: readonly LeadKey[]) =>
  keys.flatMap(({ key, kind }) => (strongKeyKinds.includes(kind) ? [`${kind} ${key}`] : []));

function shareNoes(rows: readonly ImportRow[], people: readonly Keyed[], readKeys: ReadKeys) {
  const lastNoes = new Map<string, ClearNo>();
  const byName = createLeadKeyIndex<ImportRow>();
  const all = rows.flatMap((row) => readClearNo(row) ?? []);
  if (all.length === 0) {
    return;
  }
  for (const no of all) {
    const keys = readKeys(no.line);
    byName.add(no.line, keys);
    for (const text of toStrongTexts(keys)) {
      lastNoes.set(text, chooseLastNo(lastNoes.get(text), no) ?? no);
    }
  }
  for (const { keys, lines, noes } of people) {
    const strong = toStrongTexts([...keys, ...lines.flatMap(readKeys)]);
    const found = [
      ...strong.flatMap((text) => lastNoes.get(text)?.line ?? []),
      ...byName.findByWeakKey(keys),
    ];
    const own = new Set(lines);
    noes.push(...new Set(found.filter((line) => !own.has(line))));
  }
}

export function chooseImportRows<Lead extends { keys: readonly LeadKey[] }>(
  { rejections, rows }: { rejections: readonly ImportRejection[]; rows: readonly ImportRow[] },
  { fields, knownLeads }: { fields: readonly (LeadField | null)[]; knownLeads: readonly Lead[] },
) {
  const known = knownLeads.map((lead): Keyed & { lead: Lead } => ({
    ...{ lead, keys: lead.keys, lines: [], noes: [] },
  }));
  const inList = createLeadKeyIndex<Keyed>();
  for (const person of known) {
    inList.add(person, person.keys);
  }
  const inFile = createLeadKeyIndex<Keyed>();
  const accepted: PersonLines[] = [];
  const keysOfRow = new Map<ImportRow, readonly LeadKey[]>();
  const readKeys: ReadKeys = (row) => keysOfRow.get(row) ?? readRowKeys(row, fields);

  for (const row of rows) {
    const keys = readKeys(row);
    keysOfRow.set(row, keys);
    const [inListForSure] = inList.findByStrongKey(keys);
    const found = inListForSure ?? inFile.find(keys) ?? inList.find(keys);
    if (found === undefined) {
      const person = { row, keys, lines: [row], noes: [] };
      inFile.add(person, keys);
      accepted.push(person);
    } else {
      found.lines.push(row);
    }
  }
  const leftOut = rejections.flatMap(({ row }) => row ?? []);
  shareNoes([...rows, ...leftOut], [...accepted, ...known], readKeys);
  return {
    accepted,
    known: known.filter(({ lines, noes }) => lines.length + noes.length > 0),
  };
}
