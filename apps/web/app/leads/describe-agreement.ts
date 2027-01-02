import {
  findAnswerProblem,
  isBlank,
  readAgreementAnswer,
  readAgreementDate,
} from '@swift-wing/shared';
import type { Lead, ListColumn } from '@swift-wing/shared';
import { formatNumber } from '../format-count.ts';
import { readField, readValue } from './describe-cell.ts';
import type { AgreementNotes, PageMessage } from './list-context.tsx';

type Columns = readonly ListColumn[];
type AgreementEdit = { lead: Lead; column: ListColumn; columns: Columns; isDateDeleted: boolean };
type ChangeMessage = (message: PageMessage | null) => PageMessage | null;
type CurrentList = { columns: Columns; findLead: (id: string) => Lead | undefined };

const oneIsGone =
  'The date is gone from this list only. Did this person withdraw? Put them on do not contact.';
const becauseNoColumn =
  'because this list has no column that says how they agreed. Importing a file with dates adds one.';
export const noNotes: AgreementNotes = { gone: [], uncounted: [] };

function findAnswer(lead: Lead, columns: Columns) {
  const column = columns.find(({ field }) => field === 'ads_agreement');
  return column === undefined ? undefined : { name: column.name, text: readValue(lead, column) };
}

function findDateProblem(lead: Lead, columns: Columns) {
  const answer = findAnswer(lead, columns);
  if (answer === undefined) {
    return `The date does not count, ${becauseNoColumn}`;
  }
  if (readAgreementAnswer(answer.text) !== null) {
    return undefined;
  }
  return isBlank(answer.text)
    ? `Fill in '${answer.name}' too. Without it the date does not count.`
    : `${findAnswerProblem(answer.text, false) ?? ''} Until then the date does not count.`;
}

function hasDate(lead: Lead, columns: Columns) {
  const date = readField(lead, columns, 'agreed_to_ads_on');
  return 'on' in readAgreementDate(date, { order: null, now: new Date() });
}

function describeGone(count: number) {
  return count === 1
    ? oneIsGone
    : `The dates are gone from this list only. Did these ${formatNumber(count)} people withdraw? Put them on do not contact.`;
}

function describeUncounted(leads: readonly Lead[], columns: Columns) {
  const [only, ...others] = leads;
  if (only === undefined || others.length === 0) {
    return only && findDateProblem(only, columns);
  }
  const count = `${formatNumber(leads.length)} dates do not count`;
  const answers = leads.flatMap((lead) => findAnswer(lead, columns) ?? []);
  const [first] = answers;
  if (first === undefined) {
    return `These ${count}, ${becauseNoColumn}`;
  }
  return answers.every(({ text }) => isBlank(text))
    ? `${count} yet. Fill in '${first.name}' for these people too.`
    : `${count} yet. Say in '${first.name}' how each of these people agreed.`;
}

export function describeAgreementNotes(
  notes: AgreementNotes | undefined,
  { columns, findLead }: CurrentList,
) {
  const readNow = (leads: readonly Lead[]) => leads.map((lead) => findLead(lead.id) ?? lead);
  const { gone: removed, uncounted: asked } = notes ?? noNotes;
  const gone = readNow(removed).filter((lead) => !hasDate(lead, columns));
  const uncounted = readNow(asked).filter(
    (lead) => hasDate(lead, columns) && findDateProblem(lead, columns) !== undefined,
  );
  const words = [
    gone.length === 0 ? undefined : describeGone(gone.length),
    describeUncounted(uncounted, columns),
  ];
  const [title, text] = words.filter((sentence) => sentence !== undefined);
  return title === undefined ? null : { title, text, gone };
}

export function forgetLeads(
  notes: AgreementNotes | undefined,
  leadIds: readonly string[],
): { agreement: AgreementNotes } {
  const { gone, uncounted } = notes ?? noNotes;
  const keep = (leads: readonly Lead[]) => leads.filter(({ id }) => !leadIds.includes(id));
  return { agreement: { gone: keep(gone), uncounted: keep(uncounted) } };
}

export function refreshNotes(
  notes: AgreementNotes,
  { goneIds, leads: fresh }: { goneIds: readonly string[]; leads: readonly Lead[] },
): AgreementNotes {
  const { gone, uncounted } = forgetLeads(notes, goneIds).agreement;
  const freshLeads = new Map(fresh.map((lead) => [lead.id, lead]));
  const refresh = (leads: readonly Lead[]) => leads.map((lead) => freshLeads.get(lead.id) ?? lead);
  return { gone: refresh(gone), uncounted: refresh(uncounted) };
}

export function keepNotes(current: PageMessage | null, next: PageMessage | null) {
  const isComplete = next === null || next.agreement !== undefined;
  return isComplete || current?.agreement === undefined
    ? next
    : { ...next, agreement: current.agreement };
}

function forgetLead(message: PageMessage | null, { id }: Lead): PageMessage | null {
  const { gone, uncounted } = message?.agreement ?? noNotes;
  if (message === null || ![...gone, ...uncounted].some((lead) => lead.id === id)) {
    return message;
  }
  const { agreement } = forgetLeads(message.agreement, [id]);
  if (message.title !== undefined) {
    return { ...message, agreement };
  }
  return agreement.gone.length + agreement.uncounted.length === 0 ? null : { agreement };
}

function addNote(message: PageMessage | null, kind: keyof AgreementNotes, lead: Lead) {
  const notes = forgetLeads(message?.agreement, [lead.id]).agreement;
  return { agreement: { ...notes, [kind]: [...notes[kind], lead] } };
}

export function describeAgreementEdit({
  column,
  columns,
  isDateDeleted,
  lead,
}: AgreementEdit): ChangeMessage {
  if (isDateDeleted) {
    return (message) => addNote(message, 'gone', lead);
  }
  const isAbout = column.field === 'agreed_to_ads_on' || column.field === 'ads_agreement';
  if (!isAbout || !hasDate(lead, columns)) {
    return (message) => message;
  }
  return findDateProblem(lead, columns) === undefined
    ? (message) => forgetLead(message, lead)
    : (message) => addNote(message, 'uncounted', lead);
}

export function describeDeletedDates(count: number): PageMessage | null {
  if (count === 0) {
    return null;
  }
  const title =
    count === 1
      ? `${oneIsGone} Tick their row, then choose Don't contact.`
      : `The dates are gone from this list only. Did some of these ${formatNumber(count)} people withdraw? Put them on do not contact. Tick their rows, then choose Don't contact.`;
  return { tone: 'plain', title };
}

export function mergeValue(lead: Lead, { key }: ListColumn, saved: Lead): Lead {
  const value = saved.values[key];
  const others = Object.entries(lead.values).filter(([other]) => other !== String(key));
  return {
    ...lead,
    values: Object.fromEntries(value === undefined ? others : [...others, [String(key), value]]),
  };
}
