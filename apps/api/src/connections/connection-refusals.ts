import type { ConnectionAccess } from '@swift-wing/connections';
import { describeSignInProblem } from '@swift-wing/shared';
import type { Platform, SignInProblem } from '@swift-wing/shared';
import { HttpError } from '../http-error.ts';

type ReturnAddress = { returnTo?: string };
type Refusal = { status: number; platform: Platform; problem: SignInProblem };

export function refuseSignIn(
  { status, platform, problem }: Refusal,
  details: ReturnAddress = {},
): HttpError {
  return new HttpError(status, describeSignInProblem(platform, problem), {
    code: problem,
    ...details,
  });
}

export function requirePlatform<Name extends Platform>(
  { platforms }: Pick<ConnectionAccess, 'platforms'>,
  platform: Name,
) {
  const adapter = platforms[platform];
  if (adapter === undefined) {
    throw refuseSignIn({ status: 409, platform, problem: 'not_set_up' });
  }
  return adapter;
}

export function hasExpired(platform: Platform, details?: ReturnAddress) {
  return refuseSignIn({ status: 410, platform, problem: 'sign_in_expired' }, details);
}

export function belongsToOther(platform: Platform) {
  return refuseSignIn({ status: 403, platform, problem: 'other_workspace' });
}

export function gaveNoAnswer(platform: Platform, details?: ReturnAddress) {
  return refuseSignIn({ status: 502, platform, problem: 'platform_unreachable' }, details);
}

export function gaveNoPermission(platform: Platform, details: ReturnAddress) {
  return refuseSignIn({ status: 422, platform, problem: 'permission_missing' }, details);
}

export function mayNotReplace(platform: Platform, details?: ReturnAddress) {
  return refuseSignIn({ status: 403, platform, problem: 'admin_only' }, details);
}
