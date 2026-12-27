import { index, layout, route } from '@react-router/dev/routes';
import type { RouteConfig } from '@react-router/dev/routes';

const importPage = 'routes/lists/import.tsx';

export default [
  index('routes/home.tsx'),
  route('robots.txt', 'routes/robots.ts'),
  route('sitemap.xml', 'routes/sitemap.ts'),
  route('sign-in/*', 'routes/sign-in.tsx'),
  route('sign-up/*', 'routes/sign-up.tsx'),
  route('webhooks/stripe', 'routes/stripe-webhook.ts'),
  route('workspace-deleted', 'routes/workspace-deleted.tsx'),
  route('workspace-summary', 'routes/workspace-summary.ts'),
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
      route('lists/:listId', 'routes/lists/sheet.tsx', [
        route('delete', 'routes/lists/delete.tsx'),
        route('import', importPage, { id: 'list-import' }),
        route('import/:importId', importPage, { id: 'list-import-result' }),
        route('rename', 'routes/lists/rename.tsx'),
      ]),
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
