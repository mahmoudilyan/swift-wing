import { index, layout, route } from '@react-router/dev/routes';
import type { RouteConfig } from '@react-router/dev/routes';

const accountChooser = 'routes/connect/choose-account.tsx';

export default [
  index('routes/home.tsx'),
  route('robots.txt', 'routes/robots.ts'),
  route('sitemap.xml', 'routes/sitemap.ts'),
  route('sign-in/*', 'routes/sign-in.tsx'),
  route('sign-up/*', 'routes/sign-up.tsx'),
  route('webhooks/stripe', 'routes/stripe-webhook.ts'),
  route('workspace-deleted', 'routes/workspace-deleted.tsx'),
  route('workspace-summary', 'routes/workspace-summary.ts'),
  route('connect/:platform/start', 'routes/connect/start.ts'),
  route('connect/:platform/callback', 'routes/connect/callback.ts'),
  route('connect/:platform/done', 'routes/connect/done.tsx'),
  route('ads/estimate', 'routes/ads/estimate.ts'),
  layout('routes/app-shell.tsx', [
    layout('routes/app-page.tsx', [
      route('lists', 'routes/lists/lists.tsx'),
      route('lists/new', 'routes/lists/new.tsx'),
      route('lists/:sheetId', 'routes/lists/sheet.tsx'),
      route('lists/:sheetId/import', 'routes/lists/import-result.tsx'),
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
      route('more', 'routes/more.tsx'),
      route('settings', 'routes/settings/workspace.tsx', [
        route('delete', 'routes/settings/delete.tsx'),
      ]),
      route('settings/plan', 'routes/settings/plan.tsx', [
        route('buy', 'routes/settings/buy-credits.tsx'),
        route('change/:planKey', 'routes/settings/change-plan.tsx'),
      ]),
      route('settings/connected-accounts', 'routes/settings/connected-accounts.tsx', [
        route('connect/:signInId', accountChooser, { id: 'choose-account-in-settings' }),
      ]),
      route('settings/plan/invoices/:paymentId', 'routes/settings/invoice-file.ts'),
    ]),
  ]),
] satisfies RouteConfig;
