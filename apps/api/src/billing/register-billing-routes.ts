import {
  BillingError,
  buyCredits,
  changePlan,
  describeBilling,
  describeBillingNotSetUp,
  describeFailure,
  findInvoiceFile,
  keepPlan,
  openInvoice,
  openPortal,
  previewPlan,
} from '@swift-wing/billing';
import type { Buyer, Directory } from '@swift-wing/billing';
import { findWorkspaceName } from '@swift-wing/database';
import type { Database } from '@swift-wing/database';
import { creditPurchaseSchema, planChangeSchema, portalRequestSchema } from '@swift-wing/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { isAdmin, requireAdmin, requireUser } from '../require-workspace.ts';
import type { RequireWorkspace } from '../require-workspace.ts';
import type { ConnectedBilling } from './connect-billing.ts';

type BillingRouteOptions = {
  billing: ConnectedBilling | null;
  database: Database;
  directory: Directory;
  now: () => Date;
  requireWorkspace: RequireWorkspace;
};

const querySchema = z.object({
  checkout: z.string().max(200).startsWith('cs_').optional().catch(undefined),
  invoices: z.literal('all').optional().catch(undefined),
});
const planParametersSchema = z.object({ planKey: z.string().max(40) });
const paymentParametersSchema = z.object({ paymentId: z.uuid() });

export function registerBillingRoutes(
  server: FastifyInstance,
  { billing, database, directory, now, requireWorkspace }: BillingRouteOptions,
) {
  async function openBilling(request: FastifyRequest) {
    requireAdmin(request);
    const workspaceId = await requireWorkspace(request);
    if (billing === null) {
      throw new BillingError('billing_not_set_up');
    }
    return { context: billing.context, workspaceId };
  }

  async function describeBuyer(request: FastifyRequest, workspaceId: string): Promise<Buyer> {
    const userId = requireUser(request);
    return {
      workspaceId,
      name: await findWorkspaceName(database, workspaceId),
      findEmail: () =>
        directory.findEmail(userId).catch((error: unknown) => {
          request.log.warn(
            { reason: describeFailure(error) },
            'Clerk did not return the address of the buyer',
          );
          return null;
        }),
    };
  }

  server.get('/billing', async (request, reply) => {
    const workspaceId = await requireWorkspace(request);
    const { checkout, invoices } = querySchema.parse(request.query);
    const question = {
      workspaceId,
      isAdmin: isAdmin(request),
      checkoutId: checkout,
      hasAllInvoices: invoices === 'all',
    };
    reply.header('cache-control', 'no-store');
    return billing === null
      ? describeBillingNotSetUp({ database, now }, question)
      : describeBilling(billing.context, question);
  });

  server.get('/billing/plans/:planKey/preview', async (request) => {
    const { context, workspaceId } = await openBilling(request);
    const { planKey } = planParametersSchema.parse(request.params);
    return previewPlan(context, { planKey, workspaceId });
  });

  server.post('/billing/plan', async (request) => {
    const { context, workspaceId } = await openBilling(request);
    const change = planChangeSchema.parse(request.body);
    return changePlan(context, await describeBuyer(request, workspaceId), change);
  });

  server.post('/billing/plan/keep', async (request) => {
    const { context, workspaceId } = await openBilling(request);
    return keepPlan(context, workspaceId);
  });

  server.post('/billing/credits', async (request) => {
    const { context, workspaceId } = await openBilling(request);
    const purchase = creditPurchaseSchema.parse(request.body);
    return buyCredits(context, await describeBuyer(request, workspaceId), purchase);
  });

  server.post('/billing/portal', async (request) => {
    const { context, workspaceId } = await openBilling(request);
    const { purpose } = portalRequestSchema.parse(request.body);
    return openPortal(context, { purpose, workspaceId });
  });

  server.post('/billing/open-invoice', async (request) => {
    const { context, workspaceId } = await openBilling(request);
    return openInvoice(context, workspaceId);
  });

  server.get('/billing/invoices/:paymentId/file', async (request) => {
    const { context, workspaceId } = await openBilling(request);
    const { paymentId } = paymentParametersSchema.parse(request.params);
    return findInvoiceFile(context, { paymentId, workspaceId });
  });
}
