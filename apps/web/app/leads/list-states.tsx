import { isEmptyLeadView } from '@swift-wing/shared';
import { Button, EmptyState, IconButton, Notice, VisuallyHidden } from '@swift-wing/ui';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { describeBuildResult } from './describe-build-result.ts';
import { describeCount } from './describe-count.ts';
import { useList } from './list-context.tsx';
import type { PageMessage } from './list-context.tsx';
import classes from './list-states.module.css';

function EmptyList() {
  const { addressOf, listId, state } = useList();
  if (state.head.isLive) {
    return (
      <EmptyState title="Nobody matches yet">
        Leads appear here by themselves when somebody in your lists matches.
      </EmptyState>
    );
  }
  const { build } = state.head;
  if (build?.status === 'running') {
    return build.companies === null ? (
      <EmptyState title="Adding the first people">
        They appear here by themselves. You can leave this page.
      </EmptyState>
    ) : (
      <EmptyState title="Checking the first websites">
        Each company appears here once its website was checked. You can leave this page.
      </EmptyState>
    );
  }
  return (
    <EmptyState
      title="This list is empty"
      actions={
        <>
          <Button variant="primary" icon="search" component={Link} to={`/lists/new?into=${listId}`}>
            Find people
          </Button>
          <Button icon="search" component={Link} to={`/lists/new?into=${listId}&source=companies`}>
            Find companies
          </Button>
          <Button icon="import" component={Link} to={addressOf('/import')}>
            Import a CSV
          </Button>
        </>
      }
    >
      Search for people or companies to add, or import them from a CSV. Your columns are kept.
    </EmptyState>
  );
}

function NothingMatches() {
  const { changeView } = useList();
  return (
    <EmptyState
      title="No leads match"
      actions={
        <Button
          onClick={() => {
            changeView((view) => ({ ...view, search: '', filters: [] }));
          }}
        >
          Clear search and filters
        </Button>
      }
    >
      Try fewer words, or take out a filter.
    </EmptyState>
  );
}

export function NoRows() {
  const { state } = useList();
  if (state.matchCount > 0) {
    return null;
  }
  return (
    <div className={classes['empty']}>
      {state.head.leadCount === 0 ? <EmptyList /> : <NothingMatches />}
    </div>
  );
}

function MessageNotice({ message }: { message: PageMessage }) {
  const { say } = useList();
  const { text, title, tone } = message;
  return (
    <div role={tone === 'failed' ? 'alert' : 'status'}>
      <Notice
        title={title}
        tone={tone}
        action={
          <IconButton
            icon="cross"
            label="Dismiss"
            onClick={() => {
              say(null);
            }}
          />
        }
      >
        {text}
      </Notice>
    </div>
  );
}

function BuildNotice() {
  const { state } = useList();
  const { build } = state.head;
  const [openedAt] = useState(() => Date.now());
  const [dismissed, setDismissed] = useState<string | null>(null);
  const result = describeBuildResult(build, openedAt);
  if (result === null || build?.finishedAt === dismissed) {
    return null;
  }
  const { text, title, tone } = result;
  return (
    <div role="status" className={classes['result']}>
      <Notice
        title={title}
        tone={tone}
        action={
          <IconButton
            icon="cross"
            label="Dismiss"
            onClick={() => {
              setDismissed(build?.finishedAt ?? null);
            }}
          />
        }
      >
        {text}
      </Notice>
    </div>
  );
}

export function ListNotices({ message }: { message: PageMessage | null }) {
  const { state, store, view } = useList();
  return (
    <>
      {state.head.isLive && (
        <Notice tone="plain" title="This list keeps itself up to date.">
          To change it, change the lists it is made from.
        </Notice>
      )}
      {state.hasLoadFailed && (
        <Notice
          isAnnounced
          title="Some leads did not load"
          action={
            <Button
              onClick={() => {
                store.retryLoading(view);
              }}
            >
              Try again
            </Button>
          }
        >
          We could not reach our server.
        </Notice>
      )}
      <BuildNotice />
      {message !== null && <MessageNotice message={message} />}
    </>
  );
}

const slowPause = 1000;

function SlowLoading() {
  const [isSlow, setIsSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => {
      setIsSlow(true);
    }, slowPause);
    return () => {
      clearTimeout(timer);
    };
  }, []);
  return isSlow ? 'Loading leads' : null;
}

export function ViewStatus() {
  const { state } = useList();
  const { hasLoadFailed, isChangingView, view } = state;
  return (
    <VisuallyHidden role="status">
      {isChangingView && !hasLoadFailed ? (
        <SlowLoading />
      ) : (
        !isEmptyLeadView(view) && describeCount(state)
      )}
    </VisuallyHidden>
  );
}
