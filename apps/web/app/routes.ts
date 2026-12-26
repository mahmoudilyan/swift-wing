import { index, route } from '@react-router/dev/routes';
import type { RouteConfig } from '@react-router/dev/routes';

export default [
  index('routes/home.tsx'),
  route('sign-in/*', 'routes/sign-in.tsx'),
  route('sign-up/*', 'routes/sign-up.tsx'),
  route('tables', 'routes/tables/list.tsx'),
  route('tables/new', 'routes/tables/new.tsx'),
  route('tables/new/preview', 'routes/tables/preview.ts'),
  route('tables/new/import', 'routes/tables/import.ts'),
  route('tables/:sheetId', 'routes/tables/sheet.tsx'),
  route('tables/:sheetId/import', 'routes/tables/import-result.tsx'),
] satisfies RouteConfig;
