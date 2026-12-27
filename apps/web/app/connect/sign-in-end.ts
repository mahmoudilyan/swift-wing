import {
  completedSignInSchema,
  platformSchema,
  returnToSchema,
  signInProblems,
} from '@swift-wing/shared';
import type { SignInProblem } from '@swift-wing/shared';
import { z } from 'zod';

export const connectionChannel = 'swiftwing-connection';
export const accountsAddress = '/settings/connected-accounts';

export const signInProblemSchema = z.enum(signInProblems);

export const signInEndSchema = z.object({
  platform: platformSchema,
  outcome: z.enum([...completedSignInSchema.shape.outcome.options, 'failed']),
  returnTo: returnToSchema.optional(),
  signInId: z.uuid().optional(),
  problem: signInProblemSchema.optional(),
});
export type SignInEnd = z.output<typeof signInEndSchema>;

export const channelMessageSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('ended'), end: signInEndSchema }),
  z.object({ kind: z.literal('received'), platform: platformSchema }),
]);
export type ChannelMessage = z.output<typeof channelMessageSchema>;

export function readSignInProblem(code: string | undefined): SignInProblem {
  return signInProblemSchema.safeParse(code).data ?? 'unknown';
}

export function addToAddress(address: string, words: Record<string, string>) {
  const [path = '', search = ''] = address.split('?');
  const parameters = new URLSearchParams(search);
  for (const [name, value] of Object.entries(words)) {
    parameters.set(name, value);
  }
  const query = parameters.toString();
  return query === '' ? path : `${path}?${query}`;
}

function buildChooserAddress(returnTo: string, signInId: string) {
  const [path = '', search] = returnTo.split('?');
  const address = `${path}/connect/${signInId}`;
  return search === undefined ? address : `${address}?${search}`;
}

export function findEndAddress({ outcome, platform, problem, ...end }: SignInEnd) {
  const returnTo = end.returnTo ?? accountsAddress;
  switch (outcome) {
    case 'cancelled':
      return returnTo;
    case 'connected':
      return addToAddress(returnTo, { connected: platform });
    case 'choose_account':
      return end.signInId === undefined ? returnTo : buildChooserAddress(returnTo, end.signInId);
    case 'failed':
      return addToAddress(returnTo, {
        failed: platform,
        problem: problem ?? 'unknown',
      });
  }
}

export function findParentAddress({ pathname, search }: Pick<URL, 'pathname' | 'search'>) {
  const list = new URLSearchParams(search).get('list');
  const path = pathname.replace(/\/connect(?:\/[^/]+)?$/, '');
  const address = list === null ? path : `${path}?list=${list}`;
  return returnToSchema.safeParse(address).data ?? path;
}
