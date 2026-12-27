import { index, layout, route } from '@react-router/dev/routes';
import type { RouteConfig } from '@react-router/dev/routes';

export default [
  index('routes/home.tsx'),
  route('robots.txt', 'routes/robots.ts'),
  route('sitemap.xml', 'routes/sitemap.ts'),
  route('sign-in/*', 'routes/sign-in.tsx'),
  route('sign-up/*', 'routes/sign-up.tsx'),
  route('webhooks/stripe', 'routes/stripe-webhook.ts'),
  route('workspace-deleted', 'routes/workspace-deleted.tsx'),
  route('workspace-summary', 'routes/workspace-summary.ts'),
  route('lists/:listId/rows', 'routes/leads/rows.ts'),
  route('lists/:listId/live', 'routes/leads/live.ts'),
  route('lists/:listId/commands', 'routes/leads/commands.ts'),
  route('lists/:listId/export', 'routes/leads/export.ts'),
  route('lists/:listId/leads/:leadId/detail', 'routes/leads/lead-detail.ts'),
  route('runs/live', 'routes/runs/live-page.ts'),
  route('runs/:runId/live', 'routes/runs/live.ts'),
  route('runs/:runId/commands', 'routes/runs/commands.ts'),
  route('workflows/live', 'routes/workflows/live-list.ts'),
  route('workflows/commands', 'routes/workflows/commands.ts'),
  route('workflows/options/:kind', 'routes/workflows/options.ts'),
  route('workflows/test/:testId', 'routes/workflows/test.ts'),
  route('workflows/:workflowId/live', 'routes/workflows/live.ts'),
  route('workflows/:workflowId/failures/:stepId', 'routes/workflows/failures.ts'),
  layout('routes/app-shell.tsx', [
    layout('routes/app-page.tsx', [
      route('lists', 'routes/lists/lists.tsx'),
      route('lists/new', 'routes/lists/new.tsx'),
      route('lists/:listId', 'routes/leads/list.tsx', [
        route('add-column', 'routes/leads/add-column.tsx'),
        route('run/:columnId', 'routes/leads/start-run.tsx'),
        route('leads/:leadId', 'routes/leads/lead.tsx'),
      ]),
      route('lists/:sheetId/import', 'routes/lists/import-result.tsx'),
      route('runs', 'routes/runs/history.tsx', [route(':runId', 'routes/runs/run.tsx')]),
      route('workflows', 'routes/workflows/list.tsx'),
      route('workflows/new', 'routes/workflows/new.tsx'),
      route('workflows/:workflowId', 'routes/workflows/workflow.tsx'),
      route('more', 'routes/more.tsx'),
      route('settings', 'routes/settings/workspace.tsx', [
        route('delete', 'routes/settings/delete.tsx'),
      ]),
      route('settings/plan', 'routes/settings/plan.tsx', [
        route('buy', 'routes/settings/buy-credits.tsx'),
        route('change/:planKey', 'routes/settings/change-plan.tsx'),
      ]),
      route('settings/plan/invoices/:paymentId', 'routes/settings/invoice-file.ts'),
    ]),
  ]),
] satisfies RouteConfig;
