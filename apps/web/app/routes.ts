import { index, layout, route } from '@react-router/dev/routes';
import type { RouteConfig } from '@react-router/dev/routes';

export default [
  index('routes/home.tsx'),
  route('robots.txt', 'routes/robots.ts'),
  route('sitemap.xml', 'routes/sitemap.ts'),
  route('sign-in/*', 'routes/sign-in.tsx'),
  route('sign-up/*', 'routes/sign-up.tsx'),
  route('workspace-summary', 'routes/workspace-summary.ts'),
  layout('routes/app-shell.tsx', [
    layout('routes/app-page.tsx', [
      route('lists', 'routes/lists/lists.tsx'),
      route('lists/new', 'routes/lists/new.tsx'),
      route('lists/:sheetId', 'routes/lists/sheet.tsx'),
      route('lists/:sheetId/import', 'routes/lists/import-result.tsx'),
      route('more', 'routes/more.tsx'),
    ]),
  ]),
] satisfies RouteConfig;
