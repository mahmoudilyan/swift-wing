import { workspaceSummarySchema } from '@swift-wing/shared';
import { Outlet, useMatches } from 'react-router';
import { loadFromApi } from '../call-api.server.ts';
import { LoadingLine } from '../shell/loading-line.tsx';
import { PhoneTabs } from '../shell/phone-tabs.tsx';
import { readPageFrame } from '../shell/read-page-frame.ts';
import { SideNav } from '../shell/side-nav.tsx';
import { WorkspaceSummaryProvider } from '../shell/workspace-summary.tsx';
import { useTitleFocus } from '../use-title-focus.ts';
import type { Route } from './+types/app-shell';
import classes from './app-shell.module.css';

export function loader(args: Route.LoaderArgs) {
  return loadFromApi(args, { path: '/workspace', schema: workspaceSummarySchema });
}

export default function AppShell({ loaderData }: Route.ComponentProps) {
  const { hidesPhoneTabs, pathname } = readPageFrame(useMatches());
  useTitleFocus(pathname);
  return (
    <WorkspaceSummaryProvider loaded={loaderData}>
      <a href="#content" className={classes['skip']}>
        Skip to content
      </a>
      <div className={classes['root']} data-has-tabs={hidesPhoneTabs ? undefined : true}>
        <SideNav />
        <main id="content" tabIndex={-1} className={classes['content']}>
          <LoadingLine />
          <Outlet />
        </main>
        {!hidesPhoneTabs && <PhoneTabs />}
      </div>
    </WorkspaceSummaryProvider>
  );
}
