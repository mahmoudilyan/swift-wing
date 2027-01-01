import type { Lead, ListColumn, ColumnOutput } from '@swift-wing/shared';
import type { BadgeStatus } from '@swift-wing/ui';
import { describeStatus, readCell, readField, readValue } from '../describe-cell.ts';

export type LeadLine = { status: BadgeStatus; words: string };

const missingNames: Record<ColumnOutput, string> = {
  work_email: 'email',
  phone_number: 'phone',
  company_domain: 'domain',
  job_title: 'job title',
  personal_email: 'personal email',
  whatsapp: 'WhatsApp',
  instagram: 'Instagram',
  tiktok: 'TikTok',
  snapchat: 'Snapchat',
  commercial_registration: 'commercial registration',
  tools: 'tools',
  product_count: 'product count',
  industry: 'industry',
  company_size: 'company size',
  instagram_followers: 'Instagram followers',
  tiktok_followers: 'TikTok followers',
  google_rating: 'Google rating',
  meta_ads: 'Meta ads',
  monthly_visits: 'visits',
  team_tools: 'tools in job posts',
  founder_name: 'founder',
  founder_linkedin: 'founder LinkedIn',
};

export function describeRole(lead: Pick<Lead, 'values'>, columns: readonly ListColumn[]) {
  const isNamed = readField(lead, columns, 'name') !== '';
  const company = readField(lead, columns, 'company');
  const domain = company === '' ? '' : readField(lead, columns, 'company_domain');
  return [readField(lead, columns, 'job_title'), isNamed ? company : domain]
    .filter((text) => text !== '')
    .join(', ');
}

function describeMissing(lead: Lead, columns: readonly ListColumn[]) {
  const names = columns.flatMap((column) =>
    column.output !== null && readCell(lead, column).status === 'no_match'
      ? [`no ${missingNames[column.output]}`]
      : [],
  );
  const words = names.join(', ');
  return words === '' ? null : `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
}

export function describeLine(
  lead: Lead,
  columns: readonly ListColumn[],
  drafts?: (column: ListColumn) => string | undefined,
): LeadLine | null {
  const contact = (['work_email', 'phone'] as const)
    .flatMap((field) => columns.filter((column) => column.field === field))
    .map((column) => drafts?.(column) ?? readValue(lead, column))
    .find((value) => value.trim() !== '');
  if (contact !== undefined) {
    return { status: 'done', words: contact };
  }
  const states = columns
    .filter(({ kind }) => kind === 'waterfall')
    .flatMap((column) => describeStatus(readCell(lead, column), column.output) ?? []);
  const wanted: readonly BadgeStatus[] = ['running', 'retrying', 'failed', 'queued'];
  const first = wanted
    .map((status) => states.find((state) => state.status === status))
    .find((state) => state !== undefined);
  if (first !== undefined) {
    return first;
  }
  const missing = describeMissing(lead, columns);
  return missing === null ? null : { status: 'none', words: missing };
}
