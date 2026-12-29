import { formatCredits, formatLookupTime } from '@swift-wing/shared';
import type { Lead, LeadCell, LeadDetail, LeadLookup, ListColumn } from '@swift-wing/shared';
import { describeStatus, isLookingUp, readCell, readValue } from '../describe-cell.ts';

export type LookupView = {
  value: string | null;
  note: string | null;
  canRetry: boolean;
  canEdit: boolean;
  lookup: LeadLookup | undefined;
};

const verificationWords = {
  verified: 'Verified',
  unverified: 'Unverified',
  no_status: null,
} as const;

type StatusWords = { value: string; note: string };

const plainStatuses: Partial<Record<LeadCell['status'], StatusWords>> = {
  capped: {
    value: 'Stopped at cap',
    note: 'Looking further would have gone over your limit for one lead.',
  },
  not_run: { value: 'Not run', note: 'This lead has not been looked up.' },
};

function describeNoValue(cell: LeadCell, lookup: LeadLookup | undefined): StatusWords {
  const value = describeStatus(cell)?.words ?? 'Not run';
  if (isLookingUp(cell)) {
    return { value, note: 'The answer appears here.' };
  }
  switch (cell.status) {
    case 'no_match':
      return {
        value,
        note:
          lookup?.note === 'opted_out'
            ? 'This person asked not to be looked up.'
            : 'Nobody we asked had an answer.',
      };
    case 'failed':
      return { value, note: 'We did not get an answer.' };
    case 'missing_input':
      return { value, note: 'Fill it in, then run this lead again.' };
    default:
      return plainStatuses[cell.status] ?? { value, note: '' };
  }
}

function describeFound(cell: LeadCell, lookup: LeadLookup | undefined) {
  if (cell.isTyped) {
    return 'Filled in without a lookup';
  }
  if (lookup?.lastFailed === true) {
    return 'The last lookup failed. This is the earlier answer.';
  }
  const verification = lookup?.verification ?? null;
  return verification === null ? null : verificationWords[verification];
}

export function describeLookup({ lead, lookups }: LeadDetail, column: ListColumn): LookupView {
  const cell = readCell(lead, column);
  const lookup = lookups.find(({ columnId }) => columnId === column.id);
  const value = readValue(lead, column);
  const canEdit = !isLookingUp(cell);
  if (value !== '') {
    return {
      value,
      note: describeFound(cell, lookup),
      canRetry: canEdit && !cell.isTyped && lookup?.lastFailed === true,
      canEdit,
      lookup,
    };
  }
  return { ...describeNoValue(cell, lookup), canRetry: cell.status === 'failed', canEdit, lookup };
}

export function listFacts(lookup: LeadLookup | undefined) {
  if (lookup === undefined) {
    return [];
  }
  const { costMicros, milliseconds } = lookup;
  return [
    ...(milliseconds === null
      ? []
      : [{ name: 'Time', value: formatLookupTime(milliseconds), isTotal: false }]),
    ...(costMicros === null
      ? []
      : [{ name: 'Total', value: formatCredits(costMicros), isTotal: true }]),
  ];
}

export function isWaiting(lead: Lead) {
  return Object.values(lead.cells).some(isLookingUp);
}
