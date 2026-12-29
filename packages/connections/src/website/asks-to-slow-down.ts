import type { Page } from './fetch-page.ts';

const refusals: readonly number[] = [403, 503];

export function asksToSlowDown({ headers, status }: Pick<Page, 'headers' | 'status'>) {
  const isExplained = headers['retry-after'] !== undefined || headers['cf-mitigated'] !== undefined;
  return status === 429 || (refusals.includes(status) && isExplained);
}

export function readRetryAfter({ headers }: Pick<Page, 'headers'>, now: Date): number | null {
  const text = headers['retry-after']?.trim() ?? '';
  if (/^\d{1,9}$/.test(text)) {
    return Number(text) * 1000;
  }
  const at = text === '' ? Number.NaN : Date.parse(text);
  return Number.isNaN(at) ? null : Math.max(0, at - now.getTime());
}
