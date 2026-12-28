import type { DataSourceSettings } from '@swift-wing/enrichment';
import { createFakeTreg } from '@swift-wing/enrichment/fake-treg';
import { createTregClient, tokenFingerprint } from '@swift-wing/enrichment/treg';
import type { TregLogEvent } from '@swift-wing/enrichment/treg';
import type { DataSource } from '@swift-wing/workflows';
import type { Log } from '@swift-wing/workflows/client';

type DataSourceOptions = { log: Log; fetch?: (request: Request) => Promise<Response> };

const sampleToken = 'sample';
const sampleDelayMs = 300;

export function createDataSource(
  settings: DataSourceSettings,
  { log, fetch = globalThis.fetch }: DataSourceOptions,
): DataSource {
  if (settings.mode === 'off') {
    return { mode: 'off' };
  }
  const shared = {
    now: () => new Date(),
    log: ({ level, event, ...details }: TregLogEvent) => {
      log(level, event, details);
    },
  };
  if (settings.mode === 'sample') {
    return {
      mode: 'sample',
      tokenFingerprint: tokenFingerprint(sampleToken),
      treg: createTregClient({
        ...shared,
        url: 'https://treg.example',
        token: sampleToken,
        fetch: createFakeTreg({ delayMs: sampleDelayMs }).handle,
      }),
    };
  }
  const { organizationId, token, url } = settings;
  return {
    mode: 'live',
    tokenFingerprint: tokenFingerprint(token),
    treg: createTregClient({ ...shared, url, token, organizationId, fetch }),
  };
}
