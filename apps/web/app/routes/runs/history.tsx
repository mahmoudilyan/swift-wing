import { formatCreditCount, runPageSchema } from '@swift-wing/shared';
import type { RunRecord } from '@swift-wing/shared';
import {
  Button,
  ColumnHeader,
  DataTable,
  EmptyState,
  Page,
  PageBar,
  PhoneRow,
  PhoneRows,
  RowLink,
  StatusBadge,
  TableCell,
  TableRow,
} from '@swift-wing/ui';
import { Link, Outlet, useParams, useSearchParams } from 'react-router';
import { loadFromApi } from '../../call-api.server.ts';
import { Moment, useMoments } from '../../components/moment.tsx';
import { PageBody } from '../../components/page-body.tsx';
import { PageLinks } from '../../components/page-links.tsx';
import { formatCount } from '../../format-count.ts';
import { readPage } from '../../read-page.ts';
import {
  countRunLeads,
  describePhoneNote,
  describeRunBadge,
  isRunActive,
} from '../../runs/describe-run.ts';
import type { HistoryOutlet } from '../../runs/history-outlet.ts';
import { useCreditsAfter } from '../../shell/workspace-summary.tsx';
import { useLive } from '../../use-live.ts';
import { useTitleFocus } from '../../use-title-focus.ts';
import type { Route } from './+types/history';
import classes from './history.module.css';

const activePause = 5000;
const quietPause = 60_000;

export function meta() {
  return [{ title: 'Run history | Swiftwing' }];
}

export async function loader(args: Route.LoaderArgs) {
  const page = readPage(args.request);
  const path = `/runs?page=${page}`;
  return { page, loaded: await loadFromApi(args, { path, schema: runPageSchema }) };
}

function RunBadge({ run }: { run: RunRecord }) {
  const { status, words } = describeRunBadge(run);
  return <StatusBadge status={status}>{words}</StatusBadge>;
}

function useRunAddress() {
  const [searchParams] = useSearchParams();
  return ({ id }: RunRecord) => ({ pathname: `/runs/${id}`, search: searchParams.toString() });
}

function RunTable({ runs, openId }: { runs: readonly RunRecord[]; openId: string | undefined }) {
  const addressOf = useRunAddress();
  return (
    <DataTable
      label="Runs"
      columns={[
        { key: 'started', width: 148 },
        { key: 'list', width: 288, isGrowing: true },
        { key: 'column', width: 120 },
        { key: 'status', width: 148 },
        { key: 'leads', width: 100 },
        { key: 'credits', width: 88 },
      ]}
    >
      <thead>
        <tr>
          <ColumnHeader>Started</ColumnHeader>
          <ColumnHeader>List</ColumnHeader>
          <ColumnHeader>Column</ColumnHeader>
          <ColumnHeader>Status</ColumnHeader>
          <ColumnHeader align="end">Leads</ColumnHeader>
          <ColumnHeader align="end">Credits</ColumnHeader>
        </tr>
      </thead>
      <tbody>
        {runs.map((run) => {
          const isOpen = run.id === openId;
          return (
            <TableRow key={run.id} isSelected={isOpen}>
              <TableCell>
                <RowLink
                  component={Link}
                  to={addressOf(run)}
                  preventScrollReset
                  aria-current={isOpen ? 'true' : undefined}
                >
                  <Moment at={run.createdAt} />
                </RowLink>
              </TableCell>
              <TableCell>{run.sheetName}</TableCell>
              <TableCell>{run.columnName}</TableCell>
              <TableCell>
                <RunBadge run={run} />
              </TableCell>
              <TableCell align="end">{countRunLeads(run)}</TableCell>
              <TableCell align="end">{formatCreditCount(run.spentMicros)}</TableCell>
            </TableRow>
          );
        })}
      </tbody>
    </DataTable>
  );
}

function RunRows({ runs }: { runs: readonly RunRecord[] }) {
  const addressOf = useRunAddress();
  const { formatDay } = useMoments();
  return (
    <PhoneRows label="Runs">
      {runs.map((run) => (
        <PhoneRow
          key={run.id}
          component={Link}
          to={addressOf(run)}
          preventScrollReset
          title={`${run.columnName}, ${run.sheetName}`}
          note={describePhoneNote(run, formatDay(run.createdAt))}
          state={<RunBadge run={run} />}
        />
      ))}
    </PhoneRows>
  );
}

function NoRuns() {
  return (
    <PageBody>
      <EmptyState
        title="No runs yet"
        actions={
          <Button component={Link} to="/lists">
            Open lists
          </Button>
        }
      >
        A run fills one enrichment column. Start one from a list.
      </EmptyState>
    </PageBody>
  );
}

export default function History({ loaderData: { loaded, page } }: Route.ComponentProps) {
  const { refresh, value } = useLive({
    loaded,
    address: `/runs/live?page=${page}`,
    schema: runPageSchema,
    readPause: ({ runs }) => (runs.some(isRunActive) ? activePause : quietPause),
  });
  const { runId } = useParams();
  useTitleFocus(page);
  const { runCount, runs } = value;
  const active = runs.filter(isRunActive);
  useCreditsAfter(active.map(({ id }) => id).join(' '));
  const context: HistoryOutlet = { refresh };
  return (
    <Page isFilled>
      <PageBar
        title="Run history"
        count={runCount === 0 ? undefined : formatCount(runCount, 'run')}
      />
      <div className={classes['body']}>
        <div className={classes['runs']} data-covered={runId === undefined ? undefined : true}>
          {runCount === 0 ? (
            <NoRuns />
          ) : (
            <>
              <RunTable runs={runs} openId={runId} />
              <RunRows runs={runs} />
              <PageBody>
                <PageLinks itemCount={runCount} page={page} />
              </PageBody>
            </>
          )}
        </div>
        <Outlet context={context} />
      </div>
    </Page>
  );
}
