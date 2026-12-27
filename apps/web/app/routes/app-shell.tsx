import { dataSourceStatusSchema, workspaceSummarySchema } from '@swift-wing/shared';
import { Outlet, useMatches } from 'react-router';
import type { ShouldRevalidateFunctionArgs } from 'react-router';
import { loadFromApi } from '../call-api.server.ts';
import { DataSourceProvider } from '../shell/data-source.tsx';
import { LoadingLine } from '../shell/loading-line.tsx';
import { PhoneTabs } from '../shell/phone-tabs.tsx';
import { readPageFrame } from '../shell/read-page-frame.ts';
import { ShellNotices } from '../shell/shell-notices.tsx';
import { SideNav } from '../shell/side-nav.tsx';
import { WorkspaceSummaryProvider } from '../shell/workspace-summary.tsx';
import { useTitleFocus } from '../use-title-focus.ts';
import type { Route } from './+types/app-shell';
import classes from './app-shell.module.css';

export async function loader(args: Route.LoaderArgs) {
  const [workspace, dataSource] = await Promise.all([
    loadFromApi(args, { path: '/workspace', schema: workspaceSummarySchema }),
    loadFromApi(args, { path: '/data-source', schema: dataSourceStatusSchema }),
  ]);
  return { workspace, dataSource };
}

export function shouldRevalidate({
  currentUrl,
  defaultShouldRevalidate,
  formMethod,
  nextUrl,
}: ShouldRevalidateFunctionArgs) {
  const isSearching = formMethod === undefined && currentUrl.search !== nextUrl.search;
  return defaultShouldRevalidate && !(isSearching && currentUrl.pathname === nextUrl.pathname);
}

export default function AppShell({ loaderData }: Route.ComponentProps) {
  const { hidesPhoneTabs, pathname } = readPageFrame(useMatches());
  useTitleFocus(pathname);
  return (
    <WorkspaceSummaryProvider loaded={loaderData.workspace}>
      <a href="#content" className={classes['skip']}>
        Skip to content
      </a>
      <DataSourceProvider value={loaderData.dataSource}>
        <div className={classes['root']} data-has-tabs={hidesPhoneTabs ? undefined : true}>
          <SideNav />
          <main id="content" tabIndex={-1} className={classes['content']}>
            <LoadingLine />
            <ShellNotices className={classes['notice']} />
            <Outlet />
          </main>
          {!hidesPhoneTabs && <PhoneTabs />}
        </div>
      </DataSourceProvider>
    </WorkspaceSummaryProvider>
  );
}
