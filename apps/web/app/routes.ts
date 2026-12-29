import { index, layout, route } from '@react-router/dev/routes';
import type { RouteConfig } from '@react-router/dev/routes';

const importPage = 'routes/lists/import.tsx';
const accountChooser = 'routes/connect/choose-account.tsx';

export default [
  index('routes/home.tsx'),
  route('robots.txt', 'routes/robots.ts'),
  route('sitemap.xml', 'routes/sitemap.ts'),
  route('sign-in/*', 'routes/sign-in.tsx'),
  route('sign-up/*', 'routes/sign-up.tsx'),
  route('collect', 'routes/collect.ts'),
  route('signals.js', 'routes/site-script.ts'),
  route('webhooks/stripe', 'routes/stripe-webhook.ts'),
  route('webhooks/calendly/:subscriptionId', 'routes/calendly-webhook.ts'),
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
  route('connect/:platform/start', 'routes/connect/start.ts'),
  route('connect/:platform/callback', 'routes/connect/callback.ts'),
  route('connect/:platform/done', 'routes/connect/done.tsx'),
  route('ads/estimate', 'routes/ads/estimate.ts'),
  route('workflows/live', 'routes/workflows/live-list.ts'),
  route('workflows/commands', 'routes/workflows/commands.ts'),
  route('workflows/options/:kind', 'routes/workflows/options.ts'),
  route('workflows/test/:testId', 'routes/workflows/test.ts'),
  route('workflows/:workflowId/live', 'routes/workflows/live.ts'),
  route('workflows/:workflowId/failures/:stepId', 'routes/workflows/failures.ts'),
  route('signals/live', 'routes/signals/live.ts'),
  route('signals/commands', 'routes/signals/commands.ts'),
  route('signals/tracked/live', 'routes/signals/live-tracked.ts'),
  route('signals/hits/:hitId/live', 'routes/signals/live-hit.ts'),
  layout('routes/app-shell.tsx', [
    layout('routes/app-page.tsx', [
      route('lists', 'routes/lists/lists.tsx', [
        route('import', importPage, { id: 'lists-import' }),
        route('import/:importId', importPage, { id: 'lists-import-result' }),
      ]),
      route('lists/imports/:importId/left-out.csv', 'routes/lists/left-out.ts'),
      route('lists/live', 'routes/lists/live.ts'),
      route('lists/new', 'routes/lists/new.tsx'),
      route('lists/new/preview', 'routes/lists/preview.ts'),
      route('lists/:listId', 'routes/leads/list.tsx', [
        route('add-column', 'routes/leads/add-column.tsx'),
        route('delete', 'routes/lists/delete.tsx'),
        route('import', importPage, { id: 'list-import' }),
        route('import/:importId', importPage, { id: 'list-import-result' }),
        route('leads/:leadId', 'routes/leads/lead.tsx'),
        route('rename', 'routes/lists/rename.tsx'),
        route('run/:columnId', 'routes/leads/start-run.tsx'),
      ]),
      route('runs', 'routes/runs/history.tsx', [route(':runId', 'routes/runs/run.tsx')]),
      route('ads', 'routes/ads/ads.tsx', [
        route('connect', 'routes/ads/connect.tsx'),
        route('connect/:signInId', accountChooser, { id: 'choose-account-in-ads' }),
      ]),
      route('ads/new', 'routes/ads/new.tsx', [
        route('connect/:signInId', accountChooser, { id: 'choose-account-in-new-audience' }),
      ]),
      route('ads/:audienceId', 'routes/ads/audience.tsx', [
        route('connect/:signInId', accountChooser, { id: 'choose-account-in-audience' }),
      ]),
      route('ads/:audienceId/settings', 'routes/ads/settings.tsx', [
        route('connect/:signInId', accountChooser, { id: 'choose-account-in-audience-settings' }),
      ]),
      route('signals', 'routes/signals/feed.tsx', [route('hits/:hitId', 'routes/signals/hit.tsx')]),
      route('signals/tracked', 'routes/signals/tracked.tsx'),
      route('signals/new', 'routes/signals/choose.tsx'),
      route('signals/new/:kind', 'routes/signals/new.tsx'),
      route('signals/:signalId', 'routes/signals/edit.tsx'),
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
      route('settings/integrations', 'routes/settings/integrations.tsx', [
        route('connect/:signInId', accountChooser, { id: 'choose-account-in-settings' }),
        route(':integration', 'routes/settings/integration.tsx'),
      ]),
      route('settings/connected-accounts/*', 'routes/settings/connected-accounts.ts'),
      route('settings/website-script', 'routes/settings/website-script.tsx', [
        route(':siteId/delete', 'routes/settings/delete-website.tsx'),
      ]),
      route('settings/website-script/new', 'routes/settings/new-website.tsx'),
      route('settings/website-script/:siteId', 'routes/settings/install-website.tsx'),
      route('settings/plan/invoices/:paymentId', 'routes/settings/invoice-file.ts'),
    ]),
  ]),
] satisfies RouteConfig;
