import type { Page } from './fetch-page.ts';

type Answer = Pick<Page, 'headers' | 'status'>;

export function asksToSlowDown({ headers, status }: Answer) {
  const hasTime = headers['retry-after'] !== undefined;
  const isMitigated = headers['cf-mitigated'] !== undefined;
  return (
    status === 429 || (status === 403 && hasTime) || (status === 503 && (hasTime || isMitigated))
  );
}

export function guardsItself({ headers, status }: Answer) {
  return status === 403 && headers['cf-mitigated'] !== undefined;
}

export function readRetryAfter({ headers }: Pick<Page, 'headers'>, now: Date): number | null {
  const text = headers['retry-after']?.trim() ?? '';
  if (/^\d{1,9}$/.test(text)) {
    return Number(text) * 1000;
  }
  const at = text === '' ? Number.NaN : Date.parse(text);
  return Number.isNaN(at) ? null : Math.max(0, at - now.getTime());
}
