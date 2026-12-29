import type { PauseReason } from './run-status.ts';

export const servicePauses: readonly PauseReason[] = [
  'service_unavailable',
  'provider_unavailable',
  'provider_price',
];

export function isServicePause(reason: PauseReason | null) {
  return reason !== null && servicePauses.includes(reason);
}
