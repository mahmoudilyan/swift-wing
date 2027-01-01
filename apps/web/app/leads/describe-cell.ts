import { findLeadName, holdsNumbers } from '@swift-wing/shared';
import type { Lead, LeadCell, ListColumn, ColumnOutput } from '@swift-wing/shared';
import type { BadgeStatus, IconName } from '@swift-wing/ui';

const wholeNumber = new Intl.NumberFormat('en-US');

export type DescribedCell = { status: BadgeStatus; words: string };

const missing = {
  name: 'Missing name',
  company: 'Missing company',
  domain: 'No company website found',
  instagram: 'No Instagram on the website',
  tiktok: 'No TikTok on the website',
  linkedin_url: 'No LinkedIn profile',
} as const;

function describeMissing(reason: LeadCell['reason']) {
  return reason === null || reason === 'failed' || reason === 'timed_out'
    ? missing.company
    : missing[reason];
}

type SimpleStatus = Exclude<LeadCell['status'], 'failed' | 'found' | 'missing_input' | 'not_run'>;

const simpleStatuses: Record<SimpleStatus, DescribedCell> = {
  queued: { status: 'queued', words: 'Queued' },
  looking_up: { status: 'running', words: 'Looking up' },
  trying_again: { status: 'retrying', words: 'Trying again' },
  no_match: { status: 'none', words: 'No match' },
  capped: { status: 'capped', words: 'Stopped at cap' },
};

const noneFound: DescribedCell = { status: 'none', words: 'None found' };

export function describeStatus(
  { reason, status }: LeadCell,
  output: ListColumn['output'],
): DescribedCell | null {
  switch (status) {
    case 'failed':
      return { status: 'failed', words: reason === 'timed_out' ? 'Timed out' : 'Failed' };
    case 'missing_input':
      return { status: 'none', words: describeMissing(reason) };
    case 'found':
    case 'not_run':
      return null;
    case 'no_match':
      return output === 'meta_ads' ? noneFound : simpleStatuses.no_match;
    default:
      return simpleStatuses[status];
  }
}

export function isLookingUp({ status }: LeadCell) {
  return status === 'queued' || status === 'looking_up' || status === 'trying_again';
}

const notRun: LeadCell = { status: 'not_run', reason: null, tryNumber: null, isTyped: false };

export function readCell(lead: Pick<Lead, 'cells'>, { key }: Pick<ListColumn, 'key'>) {
  return lead.cells[String(key)] ?? notRun;
}

export function readValue(lead: Pick<Lead, 'values'>, { key }: Pick<ListColumn, 'key'>) {
  return lead.values[String(key)] ?? '';
}

export function isCountColumn({ field, output }: Pick<ListColumn, 'field' | 'output'>) {
  return output !== null && field !== 'google_rating' && holdsNumbers(field);
}

export type ShownValue = { text: string; note?: string };

export function showValue(value: string, field: ListColumn['field']): ShownValue {
  if (!holdsNumbers(field)) {
    return { text: value };
  }
  if (/^\d{1,15}$/.test(value)) {
    return { text: wholeNumber.format(Number(value)) };
  }
  const [, rating, reviews] = /^(\d\.\d) \((\d{1,15})\)$/.exec(value) ?? [];
  if (rating === undefined || reviews === undefined) {
    return { text: value };
  }
  const word = reviews === '1' ? 'review' : 'reviews';
  return { text: rating, note: `${wholeNumber.format(Number(reviews))} ${word}` };
}

export function readField(
  lead: Pick<Lead, 'values'>,
  columns: readonly Pick<ListColumn, 'field' | 'key'>[],
  field: ListColumn['field'],
) {
  const column = columns.find((candidate) => candidate.field === field);
  return column === undefined ? '' : readValue(lead, column).trim();
}

export function nameLead(
  lead: Pick<Lead, 'number' | 'values'>,
  columns: readonly Pick<ListColumn, 'field' | 'key'>[],
) {
  const name = findLeadName({
    name: readField(lead, columns, 'name'),
    company: readField(lead, columns, 'company'),
    company_domain: readField(lead, columns, 'company_domain'),
  });
  return name === '' ? `Lead ${lead.number}` : name;
}

export const outputIcons: Record<ColumnOutput, IconName> = {
  work_email: 'mail',
  phone_number: 'phone',
  company_domain: 'company',
  job_title: 'account',
  personal_email: 'mail',
  whatsapp: 'talk',
  instagram: 'website',
  tiktok: 'website',
  snapchat: 'website',
  commercial_registration: 'file',
  tools: 'tool',
  product_count: 'tool',
  industry: 'company',
  company_size: 'account',
  instagram_followers: 'account',
  tiktok_followers: 'account',
  google_rating: 'website',
  meta_ads: 'signals',
  monthly_visits: 'signals',
  team_tools: 'tool',
  founder_name: 'account',
  founder_linkedin: 'account',
};

const widths: Partial<Record<NonNullable<ListColumn['field']>, number>> = {
  name: 160,
  company: 176,
  job_title: 208,
  work_email: 304,
  phone: 252,
  personal_email: 304,
};

export function readWidth({ field, width }: Pick<ListColumn, 'field' | 'width'>) {
  return (field === null ? undefined : widths[field]) ?? width;
}

export function describeProgress({ progress }: Pick<ListColumn, 'progress'>) {
  if (progress === null) {
    return undefined;
  }
  const { done, found, state, total } = progress;
  switch (state) {
    case 'not_run':
      return 'Not run';
    case 'active':
      return `${wholeNumber.format(done)} of ${wholeNumber.format(total)}`;
    case 'paused':
      return `Paused at ${wholeNumber.format(done)}`;
    case 'done':
      return `${wholeNumber.format(found)} found`;
  }
}
