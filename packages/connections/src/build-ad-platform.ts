import type { AdPlatform, AudienceRequests, SendInput } from './ad-platform.ts';
import { ignoreMissing } from './ignore-missing.ts';
import { assertBatchSize } from './sending-limits.ts';

export function buildAdPlatform({
  requests,
  ...platform
}: Pick<AdPlatform, 'name' | 'oauth' | 'limits' | 'toMatchDetails'> & {
  requests: AudienceRequests;
}): AdPlatform {
  const { sendPeople, deleteAudience, ...others } = requests;

  async function send(action: 'add' | 'remove', input: SendInput) {
    assertBatchSize(input.people, platform.limits.batchSize);
    if (input.people.length === 0) return { refusedMemberIds: [], requestId: undefined };
    return sendPeople(action, input);
  }

  return {
    ...platform,
    ...others,
    deleteAudience: (input) => ignoreMissing(deleteAudience(input)),
    addPeople: (input) => send('add', input),
    removePeople: (input) => send('remove', input),
  };
}
