import { createClerkClient } from '@clerk/fastify';

type ClerkKeys = { publishableKey: string; secretKey: string };

export function createOrganizationNames(keys: ClerkKeys) {
  const { organizations } = createClerkClient(keys);
  return async (organizationId: string) => {
    const { name } = await organizations.getOrganization({ organizationId });
    return name;
  };
}
