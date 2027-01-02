import {
  findAnswerProblem,
  isBlank,
  readAgreementAnswer,
  readAgreementDate,
} from '@swift-wing/shared';
import type { Lead, ListColumn } from '@swift-wing/shared';
import { formatNumber } from '../format-count.ts';
import { readField, readValue } from './describe-cell.ts';
import type { PageMessage } from './list-context.tsx';

type Columns = readonly ListColumn[];
type AgreementEdit = { lead: Lead; column: ListColumn; columns: Columns; isDateDeleted: boolean };
type ChangeMessage = (message: PageMessage | null) => PageMessage | null;

const oneIsGone =
  'The date is gone from this list only. Did this person withdraw? Put them on do not contact.';
const noAnswerColumn =
  'The date does not count, because this list has no column that says how they agreed. Importing a file with dates adds one.';

function findAnswer(lead: Lead, columns: Columns) {
  const column = columns.find(({ field }) => field === 'ads_agreement');
  return column === undefined ? undefined : { name: column.name, text: readValue(lead, column) };
}

function findDateProblem(lead: Lead, columns: Columns) {
  const answer = findAnswer(lead, columns);
  if (answer === undefined) {
    return noAnswerColumn;
  }
  if (readAgreementAnswer(answer.text) !== null) {
    return undefined;
  }
  return isBlank(answer.text)
    ? `Fill in '${answer.name}' too. Without it the date does not count.`
    : `${findAnswerProblem(answer.text, false) ?? ''} Until then the date does not count.`;
}

function describeGone(leads: readonly Lead[]): PageMessage | null {
  const title =
    leads.length === 1
      ? oneIsGone
      : `The dates are gone from this list only. Did these ${formatNumber(leads.length)} people withdraw? Put them on do not contact.`;
  return leads.length === 0 ? null : { tone: 'plain', title, withoutDate: leads };
}

function forgetLead(message: PageMessage | null, { id }: Lead) {
  if (message?.withoutDate?.some((lead) => lead.id === id) === true) {
    return describeGone(message.withoutDate.filter((lead) => lead.id !== id));
  }
  return message?.uncountedLeadId === id ? null : message;
}

export function describeAgreementEdit({
  column,
  columns,
  isDateDeleted,
  lead,
}: AgreementEdit): ChangeMessage {
  if (isDateDeleted) {
    return (message) => {
      const others = (message?.withoutDate ?? []).filter(({ id }) => id !== lead.id);
      return describeGone([...others, lead]);
    };
  }
  const isAbout = column.field === 'agreed_to_ads_on' || column.field === 'ads_agreement';
  const date = readField(lead, columns, 'agreed_to_ads_on');
  if (!isAbout || !('on' in readAgreementDate(date, { order: null, now: new Date() }))) {
    return (message) => message;
  }
  const title = findDateProblem(lead, columns);
  return title === undefined
    ? (message) => forgetLead(message, lead)
    : () => ({ tone: 'plain', title, uncountedLeadId: lead.id });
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
