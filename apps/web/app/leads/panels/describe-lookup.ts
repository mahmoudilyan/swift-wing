import { formatCredits, formatLookupTime, isStoreField } from '@swift-wing/shared';
import type {
  ColumnOutput,
  Lead,
  LeadCell,
  LeadDetail,
  LeadLookup,
  ListColumn,
} from '@swift-wing/shared';
import { describeStatus, isLookingUp, readCell, readValue, showValue } from '../describe-cell.ts';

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

const refusalNotes = {
  opted_out: 'This person asked not to be looked up.',
  do_not_contact: 'This person is on Do not contact.',
} as const;

type Notes = Partial<Record<LeadCell['status'], string>>;

const lookupNotes: Notes = {
  no_match: 'Nobody we asked had an answer.',
  failed: 'We did not get an answer.',
  missing_input: 'Fill it in, then run this lead again.',
};

const companyNotes: Notes = {
  no_match: 'No source knew this company.',
  failed: 'We did not get an answer.',
  missing_input: 'Fill in the website, then run this lead again.',
};

const profileNotes: Notes = {
  no_match: 'The page has no public follower count.',
  failed: 'We did not get an answer.',
  missing_input: 'We read the page of the store from its website.',
};

const founderNotes: Notes = {
  ...companyNotes,
  no_match: 'No source names a founder or owner. A manager does not count.',
};

const measureNotes: Partial<Record<ColumnOutput, Notes>> = {
  industry: companyNotes,
  company_size: companyNotes,
  founder_name: founderNotes,
  founder_linkedin: founderNotes,
  instagram_followers: profileNotes,
  tiktok_followers: profileNotes,
  google_rating: {
    ...companyNotes,
    no_match: 'No place on Google Maps names this website.',
  },
  meta_ads: {
    ...companyNotes,
    no_match: 'No running Meta ad that we saw leads to this website.',
  },
  monthly_visits: {
    ...companyNotes,
    no_match: 'No source has an estimate for this website.',
  },
  team_tools: {
    ...companyNotes,
    no_match: 'No source knows job posts of this company that name software.',
  },
};

const websiteNotes: Notes = {
  no_match: 'It is not on the website.',
  failed: 'We could not read the website.',
  missing_input: 'Fill in the website, then run this lead again.',
};

function findNotes(output: ListColumn['output']) {
  if (isStoreField(output)) {
    return websiteNotes;
  }
  return (output === null ? undefined : measureNotes[output]) ?? lookupNotes;
}

function describeNoValue(
  cell: LeadCell,
  { lookup, output }: { lookup: LeadLookup | undefined; output: ListColumn['output'] },
): StatusWords {
  const value = describeStatus(cell, output)?.words ?? 'Not run';
  if (isLookingUp(cell)) {
    return { value, note: 'The answer appears here.' };
  }
  const refusal = lookup?.note ?? null;
  if (cell.status === 'no_match' && refusal !== null) {
    return { value, note: refusalNotes[refusal] };
  }
  const note = findNotes(output)[cell.status];
  return note === undefined ? (plainStatuses[cell.status] ?? { value, note: '' }) : { value, note };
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
    const shown = showValue(value, column.field);
    return {
      value: shown.note === undefined ? shown.text : `${shown.text}, ${shown.note}`,
      note: describeFound(cell, lookup),
      canRetry: canEdit && !cell.isTyped && lookup?.lastFailed === true,
      canEdit,
      lookup,
    };
  }
  return {
    ...describeNoValue(cell, { lookup, output: column.output }),
    canRetry: cell.status === 'failed',
    canEdit,
    lookup,
  };
}

export function listFacts(lookup: LeadLookup | undefined) {
  if (lookup === undefined) {
    return [];
  }
  const { costMicros, milliseconds, source } = lookup;
  return [
    ...(source === null ? [] : [{ name: 'Source', value: source, isTotal: false }]),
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
