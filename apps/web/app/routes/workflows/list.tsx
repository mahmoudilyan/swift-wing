import { workflowListSchema, workflowOptionsSchema } from '@swift-wing/shared';
import type { WorkflowList } from '@swift-wing/shared';
import {
  Button,
  EmptyState,
  IconButton,
  Notice,
  Page,
  PageBar,
  ViewBar,
  VisuallyHidden,
} from '@swift-wing/ui';
import { Link, useNavigate, useNavigation } from 'react-router';
import { loadFromApi } from '../../call-api.server.ts';
import { PageBody } from '../../components/page-body.tsx';
import { PageLinks } from '../../components/page-links.tsx';
import { TypedSearch } from '../../components/typed-search.tsx';
import { formatCount, formatNumber } from '../../format-count.ts';
import { useCreditsAfter } from '../../shell/workspace-summary.tsx';
import { useClock } from '../../use-clock.ts';
import { useLive } from '../../use-live.ts';
import { useTitleFocus } from '../../use-title-focus.ts';
import { isMoving } from '../../workflows/describe-last-run.ts';
import { NoWorkflows, readStarterSetUp } from '../../workflows/list/no-workflows.tsx';
import { useSwitches } from '../../workflows/list/use-switches.ts';
import { WorkflowFilter } from '../../workflows/list/workflow-filter.tsx';
import classes from '../../workflows/list/workflow-list.module.css';
import { WorkflowRows } from '../../workflows/list/workflow-rows.tsx';
import { readWorkflowView, writeWorkflowView } from '../../workflows/list/workflow-view.ts';
import type { WorkflowView } from '../../workflows/list/workflow-view.ts';
import type { Route } from './+types/list';

const movingPause = 5000;
const quietPause = 60_000;

export function meta() {
  return [{ title: 'Workflows | Swiftwing' }];
}

export async function loader(args: Route.LoaderArgs) {
  const view = readWorkflowView(args.url.searchParams);
  const query = writeWorkflowView(view).toString();
  const loaded = await loadFromApi(args, {
    path: `/workflows?${query}`,
    schema: workflowListSchema,
  });
  const setUp =
    loaded.total === 0
      ? readStarterSetUp(
          await loadFromApi(args, { path: '/workflow-options', schema: workflowOptionsSchema }),
        )
      : null;
  return { loaded, loadedAt: new Date().toISOString(), query, setUp, view };
}

function useWantedView(view: WorkflowView) {
  const { location } = useNavigation();
  return location?.pathname === '/workflows'
    ? readWorkflowView(new URLSearchParams(location.search))
    : view;
}

function NothingFound({ onClear, view }: { onClear: () => void; view: WorkflowView }) {
  const hasSearch = view.search !== '';
  return (
    <PageBody>
      <EmptyState
        title={hasSearch ? `No workflow matches "${view.search}".` : 'No workflow matches.'}
        actions={
          <Button variant="quiet" onClick={onClear}>
            {hasSearch ? 'Clear search' : 'Clear filters'}
          </Button>
        }
      >
        {view.states.length === 0 ? 'Try fewer words.' : 'Try fewer words, or take out a filter.'}
      </EmptyState>
    </PageBody>
  );
}

function describeTotals({ inUse, total }: WorkflowList) {
  return `${formatCount(total, 'workflow')}, ${formatNumber(inUse)} in use`;
}

export default function Workflows({ loaderData }: Route.ComponentProps) {
  const { loaded, loadedAt, query, setUp, view } = loaderData;
  const navigate = useNavigate();
  const wanted = useWantedView(view);
  const clock = useClock(loadedAt);
  const { refresh, value } = useLive({
    loaded,
    address: `/workflows/live?${query}`,
    schema: workflowListSchema,
    readPause: ({ workflows }) =>
      workflows.some(({ state }) => isMoving(state)) ? movingPause : quietPause,
  });
  useCreditsAfter(value.workflows.map(({ creditMicros }) => creditMicros).join(' '));
  const switches = useSwitches(refresh);
  useTitleFocus(view.page);

  function change(next: Partial<WorkflowView>) {
    const changed = writeWorkflowView({ ...wanted, page: 1, ...next });
    void navigate({ search: changed.toString() }, { replace: true, preventScrollReset: true });
  }

  if (value.total === 0 && setUp !== null) {
    return (
      <Page>
        <PageBar title="Workflows" />
        <NoWorkflows setUp={setUp} />
      </Page>
    );
  }
  const { message } = switches;
  return (
    <Page>
      <PageBar
        title="Workflows"
        count={describeTotals(value)}
        actions={
          <Button variant="primary" icon="plus" component={Link} to="/workflows/new">
            New workflow
          </Button>
        }
        phoneAction={
          <span className={classes['finePointer']}>
            <IconButton
              size="phone"
              icon="plus"
              label="New workflow"
              component={Link}
              to="/workflows/new"
            />
          </span>
        }
      />
      {message?.tone === 'failed' && (
        <Notice isAnnounced title={message.title}>
          {message.text}
        </Notice>
      )}
      <div className={classes['wideOnly']}>
        <ViewBar note={<span role="status">{message?.tone === 'plain' ? message.title : ''}</span>}>
          <TypedSearch
            label="Search workflows"
            search={view.search}
            onSearch={(search) => {
              change({ search });
            }}
          />
          <WorkflowFilter
            states={wanted.states}
            onChange={(states) => {
              change({ states });
            }}
          />
        </ViewBar>
      </div>
      <VisuallyHidden role="status">
        {query !== '' && `${formatCount(value.matching, 'workflow')} found`}
      </VisuallyHidden>
      {value.workflows.length === 0 ? (
        <NothingFound
          view={view}
          onClear={() => {
            change(view.search === '' ? { states: [] } : { search: '' });
          }}
        />
      ) : (
        <>
          <WorkflowRows
            workflows={switches.show(value.workflows)}
            clock={clock}
            onSwitch={(workflow, enabled) => void switches.turn(workflow, enabled)}
          />
          <PageBody>
            <PageLinks itemCount={value.matching} page={view.page} />
          </PageBody>
        </>
      )}
    </Page>
  );
}
