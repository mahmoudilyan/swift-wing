import { describeFailure } from '@swift-wing/billing';
import type { Directory } from '@swift-wing/billing';
import {
  answerCompanyCountries,
  findBillingAccount,
  findSettings,
  readCompanyAnswer,
  saveSettings,
} from '@swift-wing/database';
import type { Database } from '@swift-wing/database';
import { listCountryNames, settingsChangeSchema } from '@swift-wing/shared';
import type { CountriesChange, Settings } from '@swift-wing/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ConnectedBilling } from '../billing/connect-billing.ts';
import type { FindUserName } from '../create-user-names.ts';
import { HttpError } from '../http-error.ts';
import { isAdmin, requireAdmin, requireOrganization, requireUser } from '../require-workspace.ts';
import type { RequireWorkspace } from '../require-workspace.ts';
import { describeStoredCountries } from './describe-stored-countries.ts';

type SettingsRouteOptions = {
  billing: ConnectedBilling | null;
  database: Database;
  directory: Directory;
  findUserName: FindUserName;
  isEmailSetUp: boolean;
  now: () => Date;
  requireWorkspace: RequireWorkspace;
};

export function registerSettingsRoutes(
  server: FastifyInstance,
  {
    billing,
    database,
    directory,
    findUserName,
    isEmailSetUp,
    now,
    requireWorkspace,
  }: SettingsRouteOptions,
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
    const [{ emails, ...workspace }, address, answer] = await Promise.all([
      readSettings(workspaceId, clerkUserId),
      findAddress(request, clerkUserId),
      readCompanyAnswer(database, workspaceId),
    ]);
    return {
      ...workspace,
      isAdmin: isAdmin(request),
      emails: { ...emails, isSetUp: isEmailSetUp, address },
      companyCountries: answer && { ...answer, givenAt: answer.givenAt.toISOString() },
    };
  }

  async function renameOrganization(request: FastifyRequest, name: string) {
    try {
      await directory.renameOrganization(requireOrganization(request), name);
    } catch (error) {
      request.log.error({ reason: describeFailure(error) }, 'Clerk did not rename an organization');
      throw new HttpError(502, 'We could not save the name. Nothing was changed.', {
        code: 'clerk_unreachable',
      });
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

  async function saveCountries(
    request: FastifyRequest,
    { workspaceId, ...change }: CountriesChange & { workspaceId: string },
  ) {
    const userId = requireUser(request);
    const saved = await answerCompanyCountries(database, {
      ...change,
      workspaceId,
      isAdmin: isAdmin(request),
      person: { userId, userName: await findUserName(userId) },
      at: now(),
    });
    if (saved.status === 'admin_only') {
      throw new HttpError(
        403,
        `${describeStoredCountries(saved.stored)} Only an admin can change them.`,
        { code: 'admin_only' },
      );
    }
    if (saved.status === 'answered_meanwhile') {
      throw new HttpError(
        409,
        `Somebody else just saved these countries: ${listCountryNames(saved.stored)}. Look at them, then save again.`,
        { code: 'countries_changed' },
      );
    }
  }

  server.get('/workspace/settings', async (request, reply) => {
    reply.header('cache-control', 'no-store');
    return describeSettings(request, await requireWorkspace(request));
  });

  server.patch('/workspace/settings', async (request) => {
    const workspaceId = await requireWorkspace(request);
    const { companyCountries, ...change } = settingsChangeSchema.parse(request.body);
    if (companyCountries !== undefined) {
      await saveCountries(request, { ...companyCountries, workspaceId });
      return describeSettings(request, workspaceId);
    }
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
