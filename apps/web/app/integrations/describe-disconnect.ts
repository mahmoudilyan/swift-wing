import { platformLabels } from '@swift-wing/shared';
import type { IntegrationUse, Platform } from '@swift-wing/shared';
import { countUses } from './integration-uses.ts';

function describeLostAudiences(count: number, uses: string) {
  const isOne = count === 1;
  return `${uses} ${isOne ? 'stops' : 'stop'} updating. People already in ${isOne ? 'it' : 'them'} stay there, and your ads keep running.`;
}

export function describeDisconnect(platform: Platform, uses: readonly IntegrationUse[]) {
  const label = platformLabels[platform];
  if (uses.length === 0) {
    return `Nothing uses ${label} now.`;
  }
  const names = countUses(uses);
  if (platform !== 'hubspot' && platform !== 'slack') {
    return describeLostAudiences(uses.length, names);
  }
  const verb = uses.length === 1 ? 'stops at its' : 'stop at their';
  return `${names} ${verb} ${label} step until you connect it again.`;
}

export function describeStopping(platform: Platform, uses: readonly IntegrationUse[]) {
  if (uses.length === 0) {
    return undefined;
  }
  const what = platform === 'hubspot' || platform === 'slack' ? 'sending' : 'updating';
  return uses.length === 1
    ? `The one above stops ${what} when you disconnect it.`
    : `The ${String(uses.length)} above stop ${what} when you disconnect it.`;
}
