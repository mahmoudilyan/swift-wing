import { createClerkClient } from '@clerk/backend';
import { isClerkAPIResponseError } from '@clerk/backend/errors';

export type Member = { userId: string; email: string };

export type Directory = {
  deleteOrganization: (organizationId: string) => Promise<void>;
  findEmail: (userId: string) => Promise<string | null>;
  listMembers: (organizationId: string) => Promise<Member[]>;
  renameOrganization: (organizationId: string, name: string) => Promise<void>;
};

const pageSize = 500;

export function createDirectory({ secretKey }: { secretKey: string }): Directory {
  const { organizations, users } = createClerkClient({ secretKey });
  return {
    async deleteOrganization(organizationId) {
      try {
        await organizations.deleteOrganization(organizationId);
      } catch (error) {
        if (!isClerkAPIResponseError(error) || error.status !== 404) {
          throw error;
        }
      }
    },
    async findEmail(userId) {
      const { primaryEmailAddress } = await users.getUser(userId);
      return primaryEmailAddress?.emailAddress ?? null;
    },
    async listMembers(organizationId) {
      const members: Member[] = [];
      let offset = 0;
      let total = 1;
      while (offset < total) {
        const { data, totalCount } = await users.getUserList({
          organizationId: [organizationId],
          limit: pageSize,
          offset,
        });
        members.push(
          ...data.flatMap(({ id, primaryEmailAddress }) =>
            primaryEmailAddress === null
              ? []
              : [{ userId: id, email: primaryEmailAddress.emailAddress }],
          ),
        );
        offset += pageSize;
        total = totalCount;
      }
      return members;
    },
    async renameOrganization(organizationId, name) {
      await organizations.updateOrganization(organizationId, { name });
    },
  };
}
