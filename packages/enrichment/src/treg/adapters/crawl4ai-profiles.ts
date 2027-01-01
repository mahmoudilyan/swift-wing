import { z } from 'zod';
import { readUsableInputs } from '../../usable-inputs.ts';
import { readWith } from './lookup-adapter.ts';
import type { LookupAdapter } from './lookup-adapter.ts';

const answerSchema = z.object({
  rows: z.array(
    z.object({ username: z.string(), followers: z.number().int().nonnegative().nullish() }),
  ),
});

function describeProfile(network: 'instagram' | 'tiktok') {
  return {
    method: 'POST',
    missStatuses: [],
    throttleStatuses: [],
    toRequest: (inputs) => {
      const username = readUsableInputs(inputs)[network];
      return username === undefined ? null : { username };
    },
    readAnswer: (body, inputs) =>
      readWith(answerSchema, body, ({ rows: [profile] }) => {
        if (profile === undefined || typeof profile.followers !== 'number') {
          return { kind: 'not_found' };
        }
        return profile.username.toLowerCase() === readUsableInputs(inputs)[network]
          ? { kind: 'found', value: String(profile.followers), verification: null }
          : { kind: 'rejected' };
      }),
  } as const satisfies Omit<LookupAdapter, 'endpointId'>;
}

export const crawl4aiInstagramProfile = {
  endpointId: 'crawl4ai.instagram.user.profile',
  ...describeProfile('instagram'),
} as const satisfies LookupAdapter;

export const crawl4aiTiktokProfile = {
  endpointId: 'crawl4ai.tiktok.user.profile',
  ...describeProfile('tiktok'),
} as const satisfies LookupAdapter;
