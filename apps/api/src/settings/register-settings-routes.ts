import { describeFailure } from '@swift-wing/billing';
import type { Directory } from '@swift-wing/billing';
import { findBillingAccount, findSettings, saveSettings } from '@swift-wing/database';
import type { Database } from '@swift-wing/database';
import { settingsChangeSchema } from '@swift-wing/shared';
import type { Settings } from '@swift-wing/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ConnectedBilling } from '../billing/connect-billing.ts';
import { HttpError } from '../http-error.ts';
import { isAdmin, requireAdmin, requireOrganization, requireUser } from '../require-workspace.ts';
import type { RequireWorkspace } from '../require-workspace.ts';

type SettingsRouteOptions = {
  billing: ConnectedBilling | null;
  database: Database;
  directory: Directory;
  isEmailSetUp: boolean;
  requireWorkspace: RequireWorkspace;
};

export function registerSettingsRoutes(
  server: FastifyInstance,
  { billing, database, directory, isEmailSetUp, requireWorkspace }: SettingsRouteOptions,
) {
  async function readSettings(workspaceId: string, clerkUserId: string) {
    const settings = await findSettings(database, { workspaceId, clerkUserId });
    if (settings === undefined) {
      throw new HttpError(404, 'This workspace does not exist.');
    }
    return settings;
  }

  async function findAddress(request: FastifyRequest, clerkUserId: string) {
    if (!isEmailSetUp) {
      return null;
    }
    try {
      return await directory.findEmail(clerkUserId);
    } catch (error) {
      request.log.warn({ reason: describeFailure(error) }, 'Clerk did not return an address');
      return null;
    }
  }

  async function describeSettings(request: FastifyRequest, workspaceId: string): Promise<Settings> {
    const clerkUserId = requireUser(request);
    const [{ emails, ...workspace }, address] = await Promise.all([
      readSettings(workspaceId, clerkUserId),
      findAddress(request, clerkUserId),
    ]);
    return {
      ...workspace,
      isAdmin: isAdmin(request),
      emails: { ...emails, isSetUp: isEmailSetUp, address },
    };
  }

  async function renameOrganization(request: FastifyRequest, name: string) {
    try {
      await directory.renameOrganization(requireOrganization(request), name);
    } catch (error) {
      request.log.error({ reason: describeFailure(error) }, 'Clerk did not rename an organization');
      throw new HttpError(
        502,
        'We could not save the name. Nothing was changed.',
        'clerk_unreachable',
      );
    }
  }

  async function renameCustomer(request: FastifyRequest, workspaceId: string, name: string) {
    const account = await findBillingAccount(database, workspaceId);
    if (billing === null || account === undefined) {
      return;
    }
    try {
      await billing.context.stripe.customers.update(account.stripeCustomerId, { name });
    } catch (error) {
      request.log.warn({ reason: describeFailure(error) }, 'The name on invoices is changed later');
    }
  }

  server.get('/workspace/settings', async (request, reply) => {
    reply.header('cache-control', 'no-store');
    return describeSettings(request, await requireWorkspace(request));
  });

  server.patch('/workspace/settings', async (request) => {
    const workspaceId = await requireWorkspace(request);
    const change = settingsChangeSchema.parse(request.body);
    const clerkUserId = requireUser(request);
    if (change.workspace !== undefined) {
      requireAdmin(request);
      const { name } = change.workspace;
      const { name: before } = await readSettings(workspaceId, clerkUserId);
      if (name !== before) {
        await renameOrganization(request, name);
      }
      await saveSettings(database, { workspaceId, clerkUserId, ...change });
      if (name !== before) {
        await renameCustomer(request, workspaceId, name);
      }
    } else {
      await saveSettings(database, { workspaceId, clerkUserId, ...change });
    }
    return describeSettings(request, workspaceId);
  });
}
