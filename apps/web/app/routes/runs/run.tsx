import { runRecordSchema } from '@swift-wing/shared';
import { useNavigate, useOutletContext, useSearchParams } from 'react-router';
import { loadFromApi } from '../../call-api.server.ts';
import type { HistoryOutlet } from '../../runs/history-outlet.ts';
import { RunPanel } from '../../runs/run-panel.tsx';
import type { PageHandle } from '../../shell/read-page-frame.ts';
import type { Route } from './+types/run';

export const handle: PageHandle = { hidesPhoneTabs: true, isOverlay: true };

export function meta({ loaderData: run }: Route.MetaArgs) {
  return [{ title: `${run.columnName}, ${run.sheetName} | Swiftwing` }];
}

export function loader(args: Route.LoaderArgs) {
  const path = `/runs/${encodeURIComponent(args.params.runId)}`;
  return loadFromApi(args, { path, schema: runRecordSchema });
}

export default function OpenRun({ loaderData: run }: Route.ComponentProps) {
  const { refresh } = useOutletContext<HistoryOutlet>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  return (
    <RunPanel
      key={run.id}
      loaded={run}
      onChanged={refresh}
      onClose={() =>
        void navigate(
          { pathname: '/runs', search: searchParams.toString() },
          { preventScrollReset: true },
        )
      }
    />
  );
}
