import { platformLabels } from './workflow-context.ts';
import type { Platform } from './workflow-context.ts';

export const signInProblems = [
  'admin_only',
  'not_set_up',
  'other_workspace',
  'permission_missing',
  'platform_unreachable',
  'sign_in_expired',
  'too_many_sign_ins',
  'unknown',
] as const;
export type SignInProblem = (typeof signInProblems)[number];

const permissions: Record<Platform, string> = {
  linkedin: 'manage audiences',
  meta: 'manage audiences',
  google_ads: 'manage audiences',
  hubspot: 'save contacts',
  slack: 'post messages',
  calendly: 'read your meetings',
};

export function describeSignInProblem(platform: Platform, problem: SignInProblem): string {
  const label = platformLabels[platform];
  const words: Record<SignInProblem, string> = {
    admin_only: 'Only an admin of this workspace can connect another account instead.',
    not_set_up: `${label} isn't set up on this server.`,
    other_workspace: 'You switched workspace while signing in. Switch back and try again.',
    permission_missing: `${label} didn't give Swiftwing permission to ${permissions[platform]}. Try again and allow everything it asks for.`,
    platform_unreachable: `${label} didn't answer. Try again.`,
    sign_in_expired: 'This sign-in has expired. Try again.',
    too_many_sign_ins: 'Too many sign-ins. Try again in a few minutes.',
    unknown: `We could not connect ${label}. Try again.`,
  };
  return words[problem];
}
