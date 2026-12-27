import { createClerkClient } from '@clerk/fastify';

export type FindUserName = (userId: string) => Promise<string>;

export function createUserNames({ secretKey }: { secretKey: string }): FindUserName {
  const { users } = createClerkClient({ secretKey });
  return async (userId) => {
    const { fullName, primaryEmailAddress, username } = await users.getUser(userId);
    return fullName ?? primaryEmailAddress?.emailAddress ?? username ?? 'A member';
  };
}
