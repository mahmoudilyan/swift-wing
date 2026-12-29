import { isAdPlatform, platformLabels } from '@swift-wing/shared';
import type { IntegrationUse, Platform } from '@swift-wing/shared';
import { countUses } from './integration-uses.ts';

function describeLostAudiences(count: number, uses: string) {
  const isOne = count === 1;
  return `${uses} ${isOne ? 'stops' : 'stop'} updating. People already in ${isOne ? 'it' : 'them'} stay there, and your ads keep running.`;
}

function describeLostSignals(count: number, uses: string) {
  return count === 1
    ? `${uses} is switched off, and stays off until you switch it on again.`
    : `${uses} are switched off, and stay off until you switch them on again.`;
}

export function describeDisconnect(platform: Platform, uses: readonly IntegrationUse[]) {
  const label = platformLabels[platform];
  if (uses.length === 0) {
    return `Nothing uses ${label} now.`;
  }
  const names = countUses(uses);
  if (platform === 'calendly') {
    return describeLostSignals(uses.length, names);
  }
  if (isAdPlatform(platform)) {
    return describeLostAudiences(uses.length, names);
  }
  if (platform === 'hubspot') {
    const verb = uses.length === 1 ? 'needs' : 'need';
    return `${names} ${verb} HubSpot. Leads stop at its steps, and signals that leave out customers wait, until you connect it again.`;
  }
  const verb = uses.length === 1 ? 'stops at its' : 'stop at their';
  return `${names} ${verb} ${label} step until you connect it again.`;
}

const stoppings: Record<Platform, readonly [one: string, many: string]> = {
  linkedin: ['stops updating', 'stop updating'],
  meta: ['stops updating', 'stop updating'],
  google_ads: ['stops updating', 'stop updating'],
  hubspot: ['stops or waits', 'stop or wait'],
  slack: ['stops sending', 'stop sending'],
  calendly: ['is switched off', 'are switched off'],
};

export function describeStopping(platform: Platform, uses: readonly IntegrationUse[]) {
  if (uses.length === 0) {
    return undefined;
  }
  const [one, many] = stoppings[platform];
  return uses.length === 1
    ? `The one above ${one} when you disconnect it.`
    : `The ${String(uses.length)} above ${many} when you disconnect it.`;
}
