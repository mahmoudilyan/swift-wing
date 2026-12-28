import { platformLabels } from '@swift-wing/shared';
import type { Platform } from '@swift-wing/shared';

export function describeConnect(platform: Platform) {
  return `Connect ${platformLabels[platform]}`;
}

export function describeSignInAgain(platform: Platform) {
  return `Sign in again to ${platformLabels[platform]}`;
}
