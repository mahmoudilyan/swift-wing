import type { ConnectionAccess } from '@swift-wing/connections';
import { platformLabels } from '@swift-wing/shared';
import type { Platform } from '@swift-wing/shared';
import { HttpError } from '../http-error.ts';

type ReturnAddress = { returnTo?: string };

const permissions: Record<Platform, string> = {
  linkedin: 'manage audiences',
  meta: 'manage audiences',
  google_ads: 'manage audiences',
  hubspot: 'save contacts',
  slack: 'post messages',
};

export function requirePlatform<Name extends Platform>(
  { platforms }: Pick<ConnectionAccess, 'platforms'>,
  platform: Name,
) {
  const adapter = platforms[platform];
  if (adapter === undefined) {
    throw new HttpError(409, `${platformLabels[platform]} isn't set up on this server.`, {
      code: 'not_set_up',
    });
  }
  return adapter;
}

export function hasExpired(details: ReturnAddress = {}) {
  return new HttpError(410, 'This sign-in has expired. Try again.', {
    code: 'sign_in_expired',
    ...details,
  });
}

export function belongsToOther() {
  return new HttpError(403, 'You switched workspace while signing in. Switch back and try again.', {
    code: 'other_workspace',
  });
}

export function gaveNoAnswer(platform: Platform, details: ReturnAddress = {}) {
  return new HttpError(502, `${platformLabels[platform]} didn't answer. Try again.`, {
    code: 'platform_unreachable',
    ...details,
  });
}

export function gaveNoPermission(platform: Platform, details: ReturnAddress) {
  return new HttpError(
    422,
    `${platformLabels[platform]} didn't give Swiftwing permission to ${permissions[platform]}. Try again and allow everything it asks for.`,
    { code: 'permission_missing', ...details },
  );
}
