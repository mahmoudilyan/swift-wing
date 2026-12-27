import { getAuth } from '@clerk/fastify';
import { ensureWorkspace, findWorkspaceState } from '@swift-wing/database';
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

export function requireOrganization(request: FastifyRequest): string {
  const { orgId } = getAuth(request);
  if (!orgId) {
    throw new HttpError(403, 'Choose an organization first.');
  }
  return orgId;
}

export function requireUser(request: FastifyRequest): string {
  const { userId } = getAuth(request);
  if (!userId) {
    throw new HttpError(401, 'Unauthenticated');
  }
  return userId;
}

export function isAdmin(request: FastifyRequest): boolean {
  return getAuth(request).orgRole === 'org:admin';
}

export function requireAdmin(request: FastifyRequest): void {
  if (!isAdmin(request)) {
    throw new HttpError(403, 'Only an admin of this workspace can do this.', {
      code: 'admin_only',
    });
  }
}

export function createRequireWorkspace({
  database,
  findOrganizationName,
  monthlyAllowanceMicros,
}: WorkspaceOptions): RequireWorkspace {
  return async (request) => {
    const organizationId = requireOrganization(request);
    const workspace = await findWorkspaceState(database, organizationId);
    if (workspace === undefined) {
      return ensureWorkspace(database, {
        clerkOrganizationId: organizationId,
        monthlyAllowanceMicros,
        findName: () => findOrganizationName(organizationId),
      });
    }
    if (workspace.deletedAt !== null) {
      throw new HttpError(410, 'This workspace was deleted.', { code: 'workspace_deleted' });
    }
    return workspace.id;
  };
}
