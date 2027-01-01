import { describeRunStatus, formatCredits } from '@swift-wing/shared';
import type { ColumnOutput, RunRecord, RunSummary } from '@swift-wing/shared';
import type { BadgeStatus } from '@swift-wing/ui';
import { formatCount, formatNumber } from '../format-count.ts';

const badges: Record<RunSummary['status'], BadgeStatus> = {
  starting: 'running',
  running: 'running',
  stopping: 'paused',
  stopped: 'paused',
  paused: 'paused',
  ending: 'ended',
  ended: 'ended',
  finished: 'done',
};

export function describeRunBadge({ status }: Pick<RunSummary, 'status'>) {
  return { status: badges[status], words: describeRunStatus(status) };
}

const activeStatuses: readonly RunSummary['status'][] = [
  'starting',
  'running',
  'stopping',
  'ending',
];

export function isRunActive({ status }: Pick<RunSummary, 'status'>) {
  return activeStatuses.includes(status);
}

type Counted = Pick<RunSummary, 'doneCount' | 'leadCount' | 'status'>;

export function countRunLeads({ doneCount, leadCount, status }: Counted) {
  return status === 'finished'
    ? formatNumber(leadCount)
    : `${formatNumber(doneCount)} of ${formatNumber(leadCount)}`;
}

export function nameRunLeads(run: Counted) {
  return run.status === 'finished'
    ? formatCount(run.leadCount, 'lead')
    : `${formatNumber(run.doneCount)} of ${formatCount(run.leadCount, 'lead')}`;
}

export function describePhoneNote(run: RunRecord, day: string) {
  return `${day}, ${nameRunLeads(run)}, ${formatCredits(run.spentMicros)}`;
}

const nouns: Record<ColumnOutput, string> = {
  work_email: 'email',
  phone_number: 'phone',
  company_domain: 'domain',
  job_title: 'job title',
  personal_email: 'personal email',
  whatsapp: 'WhatsApp number',
  instagram: 'Instagram page',
  tiktok: 'TikTok page',
  snapchat: 'Snapchat page',
  commercial_registration: 'commercial registration',
  tools: 'list of tools',
  product_count: 'product count',
  industry: 'industry',
  company_size: 'company size',
  instagram_followers: 'follower count',
  tiktok_followers: 'follower count',
  google_rating: 'Google rating',
  meta_ads: 'store with Meta ads',
  monthly_visits: 'visit count',
  team_tools: 'list of tools',
  founder_name: 'founder',
  founder_linkedin: 'founder profile',
};

export function listRunResults({ failed, found, noMatch, skipped }: RunRecord) {
  return [
    { name: 'Found', value: formatNumber(found) },
    { name: 'No match', value: formatNumber(noMatch) },
    { name: 'Failed', value: formatNumber(failed) },
    ...(skipped > 0 ? [{ name: 'Not looked up', value: formatNumber(skipped) }] : []),
  ];
}

export function listRunCredits({ found, limitMicros, output, spentMicros }: RunRecord) {
  return [
    { name: 'Spent', value: formatCredits(spentMicros), isTotal: true },
    ...(found > 0
      ? [
          {
            name: `For each ${nouns[output]} found`,
            value: formatCredits(spentMicros / found),
            isTotal: false,
          },
        ]
      : []),
    {
      name: 'Spending limit',
      value: limitMicros === null ? 'No limit' : formatCredits(limitMicros, 'most'),
      isTotal: false,
    },
  ];
}
