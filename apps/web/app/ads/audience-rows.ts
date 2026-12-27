import {
  adPlatforms,
  adPlatformSchema,
  platformLabels,
  roundToTwoDigits,
} from '@swift-wing/shared';
import type { AdPlatform, AudienceSummary, AudienceTarget, TargetState } from '@swift-wing/shared';
import { z } from 'zod';
import { formatCount, formatNumber } from '../format-count.ts';

export type AudienceRow = { audience: AudienceSummary; target: AudienceTarget };

export const statusGroups = ['up_to_date', 'matching', 'needs_attention', 'paused'] as const;
export type StatusGroup = (typeof statusGroups)[number];

export const statusGroupLabels: Record<StatusGroup, string> = {
  up_to_date: 'Up to date',
  matching: 'Matching',
  needs_attention: 'Needs attention',
  paused: 'Paused',
};

const groupOf: Record<TargetState, StatusGroup> = {
  up_to_date: 'up_to_date',
  sending: 'matching',
  matching: 'matching',
  paused: 'paused',
  sample_data: 'paused',
  list_deleted: 'needs_attention',
  signed_out: 'needs_attention',
  disconnected: 'needs_attention',
  failed: 'needs_attention',
  no_answer: 'needs_attention',
  too_small: 'needs_attention',
};

export type AudienceFilter = {
  search: string;
  platforms: readonly AdPlatform[];
  statuses: readonly StatusGroup[];
};

export function listRows(audiences: readonly AudienceSummary[]): AudienceRow[] {
  return audiences.flatMap((audience) => audience.targets.map((target) => ({ audience, target })));
}

export function describeRowCount(rows: readonly AudienceRow[]) {
  if (rows.length === 0) {
    return undefined;
  }
  const count = new Set(rows.map(({ target }) => target.platform)).size;
  return `${formatNumber(rows.length)} on ${formatCount(count, 'platform')}`;
}

function readList<Value extends string>(
  parameters: URLSearchParams,
  name: string,
  schema: z.ZodType<Value>,
) {
  return parameters.getAll(name).flatMap((text) => {
    const { data } = schema.safeParse(text);
    return data === undefined ? [] : [data];
  });
}

export function readFilter(parameters: URLSearchParams): AudienceFilter {
  return {
    search: parameters.get('q') ?? '',
    platforms: readList(parameters, 'platform', adPlatformSchema),
    statuses: readList(parameters, 'status', z.enum(statusGroups)),
  };
}

export function writeFilter(
  parameters: URLSearchParams,
  { platforms, search, statuses }: AudienceFilter,
) {
  const next = new URLSearchParams(parameters);
  for (const name of ['q', 'platform', 'status']) {
    next.delete(name);
  }
  if (search !== '') {
    next.set('q', search);
  }
  adPlatforms
    .filter((platform) => platforms.includes(platform))
    .forEach((platform) => {
      next.append('platform', platform);
    });
  statusGroups
    .filter((status) => statuses.includes(status))
    .forEach((status) => {
      next.append('status', status);
    });
  return next;
}

export function filterRows(
  rows: readonly AudienceRow[],
  { platforms, search, statuses }: AudienceFilter,
) {
  const wanted = search.trim().toLocaleLowerCase();
  return rows.filter(({ audience, target }) => {
    const names = [audience.name, audience.list?.name ?? ''];
    return (
      names.some((name) => name.toLocaleLowerCase().includes(wanted)) &&
      (platforms.length === 0 || platforms.includes(target.platform)) &&
      (statuses.length === 0 || statuses.includes(groupOf[target.state]))
    );
  });
}

export function isWaiting({ state }: AudienceTarget) {
  return state === 'sending' || state === 'matching';
}

export function describePhoneNote({ leadCount, matched, platform }: AudienceTarget) {
  const label = platformLabels[platform];
  if (matched === null) {
    return `${label}, ${formatCount(leadCount, 'lead')}`;
  }
  const count = matched.isExact
    ? formatNumber(matched.count)
    : `about ${formatNumber(roundToTwoDigits(matched.count))}`;
  return `${label}, ${count} of ${formatNumber(leadCount)} matched`;
}
