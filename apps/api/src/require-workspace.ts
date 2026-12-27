import { getAuth } from '@clerk/fastify';
import { ensureWorkspace } from '@swift-wing/database';
import type { Database } from '@swift-wing/database';
import type { FastifyRequest } from 'fastify';
import { HttpError } from './http-error.ts';

export type RequireWorkspace = (request: FastifyRequest) => Promise<string>;

export type WorkspaceRouteOptions = { database: Database; requireWorkspace: RequireWorkspace };

export type WorkspaceOptions = {
  database: Database;
  findOrganizationName: (organizationId: string) => Promise<string>;
  monthlyAllowanceMicros: number | null;
};

export function createRequireWorkspace({
  database,
  findOrganizationName,
  monthlyAllowanceMicros,
}: WorkspaceOptions): RequireWorkspace {
  return async (request) => {
    const { orgId } = getAuth(request);
    if (!orgId) {
      throw new HttpError(403, 'Choose an organization first.');
    }
    return ensureWorkspace(database, {
      clerkOrganizationId: orgId,
      monthlyAllowanceMicros,
      findName: () => findOrganizationName(orgId),
    });
  };
}
