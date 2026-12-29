import { formatCredits, signalKindLabels, trackedSignalsSchema } from '@swift-wing/shared';
import type { TrackedSignals } from '@swift-wing/shared';
import { Button, ChoiceRow, EmptyState, Notice, SearchField, VisuallyHidden } from '@swift-wing/ui';
import { useState } from 'react';
import { Link, useNavigate, useNavigation } from 'react-router';
import { TypedSearch } from '../components/typed-search.tsx';
import type { Moments } from '../describe-time.ts';
import { formatCount, formatNumber } from '../format-count.ts';
import { useLive } from '../use-live.ts';
import { useTakenParameters } from '../use-taken-parameters.ts';
import { describeWaitingSignals } from './describe-customers.ts';
import { LoadingFeed } from './feed-rows.tsx';
import { FilterGroup, FilterPopover } from './signal-filter.tsx';
import {
  FailedNotice,
  feedAddress,
  newSignalAddress,
  SignalsBar,
  trackedAddress,
} from './signals-bar.tsx';
import classes from './signals.module.css';
import { TrackedRows } from './tracked-rows.tsx';
import {
  listKindChoices,
  matchesTrackedFilter,
  pickTracked,
  toggleTrackedFilter,
  trackedStateLabels,
  trackedStates,
  writeTrackedView,
} from './tracked-view.ts';
import type { TrackedFilter, TrackedView } from './tracked-view.ts';
import { useSignalSwitches } from './use-signal-switches.ts';

const checkingPause = 5000;
const quietPause = 30_000;

type FilterMenuProps = {
  signals: TrackedSignals['signals'];
  filters: readonly TrackedFilter[];
  onChange: (filters: TrackedFilter[]) => void;
};

function TrackedFilterMenu({ filters, onChange, signals }: FilterMenuProps) {
  const renderChoice = (filter: TrackedFilter, label: string) => (
    <ChoiceRow
      key={filter}
      label={label}
      count={signals.filter((signal) => matchesTrackedFilter(signal, filter)).length}
      checked={filters.includes(filter)}
      onChange={(isChosen) => {
        onChange(toggleTrackedFilter(filters, filter, isChosen));
      }}
    />
  );
  return (
    <FilterPopover count={filters.length}>
      <FilterGroup title="Signal">
        {listKindChoices(signals, filters).map((kind) =>
          renderChoice(kind, signalKindLabels[kind]),
        )}
      </FilterGroup>
      <FilterGroup title="State">
        {trackedStates.map((state) => renderChoice(state, trackedStateLabels[state]))}
      </FilterGroup>
    </FilterPopover>
  );
}

function NothingTracked() {
  return (
    <EmptyState
      title="You track nothing yet"
      actions={
        <Button variant="primary" icon="plus" component={Link} to={newSignalAddress}>
          New signal
        </Button>
      }
    >
      Choose what Swiftwing should watch for, such as a visit to your pricing page.
    </EmptyState>
  );
}

type NothingFoundProps = { view: TrackedView; onClear: () => void };

function NothingFound({ onClear, view }: NothingFoundProps) {
  return (
    <EmptyState
      title={view.search === '' ? 'No signal matches' : `No signal matches "${view.search}"`}
      actions={<Button onClick={onClear}>Clear search and filters</Button>}
    >
      {view.search === '' ? 'Take out a filter to see more.' : 'Try fewer words.'}
    </EmptyState>
  );
}

const doneWords = {
  made: { title: 'Swiftwing is watching for it', text: 'What it finds shows up in what happened.' },
  saved: { title: 'Signal saved', text: 'It counts from now.' },
  deleted: { title: 'Signal deleted', text: 'Companies it found stay in your lists.' },
} as const;

const doneNames = ['done'] as const;

function DoneNotice() {
  const { done } = useTakenParameters(doneNames);
  const [isHidden, setIsHidden] = useState(false);
  const words = Object.entries(doneWords).find(([name]) => name === done)?.[1];
  return (
    <div role="status">
      {words !== undefined && !isHidden && (
        <Notice
          tone="done"
          title={words.title}
          action={
            <Button
              variant="quiet"
              onClick={() => {
                setIsHidden(true);
              }}
            >
              Hide this
            </Button>
          }
        >
          {words.text}
        </Notice>
      )}
    </div>
  );
}

function WaitingNotice({ signals }: Pick<TrackedSignals, 'signals'>) {
  const waiting = describeWaitingSignals(signals);
  if (waiting === undefined) {
    return null;
  }
  const { text, title, wayOut } = waiting;
  return (
    <Notice
      title={title}
      action={
        wayOut !== undefined && (
          <Button component={Link} to={wayOut.to}>
            {wayOut.words}
          </Button>
        )
      }
    >
      {text}
    </Notice>
  );
}

function describeNote(tracked: TrackedSignals, shownCount: number, isNarrowed: boolean) {
  if (isNarrowed) {
    return `${formatNumber(shownCount)} of ${formatCount(tracked.signals.length, 'signal')}`;
  }
  return tracked.creditMicros === 0
    ? undefined
    : `${formatCredits(tracked.creditMicros)} used on signals this month`;
}

function LoadingTools() {
  return (
    <>
      <SearchField
        disabled
        label="Search companies"
        placeholder="Search companies"
        value=""
        onChange={() => undefined}
      />
      <Button variant="quiet" icon="filter" disabled>
        Filter
      </Button>
    </>
  );
}

type TrackedPageProps = { loaded: TrackedSignals; moments: Moments; view: TrackedView };

export function TrackedPage({ loaded, moments, view }: TrackedPageProps) {
  const navigate = useNavigate();
  const { location: next } = useNavigation();
  const { refresh, value } = useLive({
    loaded,
    address: `${trackedAddress}/live`,
    schema: trackedSignalsSchema,
    readPause: ({ signals }) =>
      signals.some(({ check }) => check.state === 'checking') ? checkingPause : quietPause,
  });
  const switches = useSignalSwitches(refresh);
  const shown = pickTracked(value.signals, view);
  const isNarrowed = view.search !== '' || view.filters.length > 0;
  const isLeaving = next?.pathname === feedAddress;

  function change(part: Partial<TrackedView>) {
    const search = writeTrackedView({ ...view, ...part }).toString();
    void navigate({ search }, { preventScrollReset: true, replace: true });
  }

  if (isLeaving) {
    return (
      <>
        <SignalsBar view={trackedAddress} count={undefined} note={undefined} isNarrowed={false}>
          <LoadingTools />
        </SignalsBar>
        <LoadingFeed />
      </>
    );
  }

  const nothing =
    value.signals.length === 0 ? (
      <NothingTracked />
    ) : (
      <NothingFound
        view={view}
        onClear={() => {
          change({ search: '', filters: [] });
        }}
      />
    );
  return (
    <>
      <SignalsBar
        view={trackedAddress}
        count={`${formatCount(value.signals.length, 'signal')}, ${formatNumber(value.inUse)} in use`}
        note={describeNote(value, shown.length, isNarrowed)}
        isNarrowed={isNarrowed}
      >
        <TypedSearch
          label="Search signals"
          search={view.search}
          onSearch={(search) => {
            change({ search });
          }}
        />
        <TrackedFilterMenu
          signals={value.signals}
          filters={view.filters}
          onChange={(filters) => {
            change({ filters });
          }}
        />
      </SignalsBar>
      {switches.problem === null ? <DoneNotice /> : <FailedNotice title={switches.problem} />}
      <WaitingNotice signals={value.signals} />
      <VisuallyHidden role="status">
        {isNarrowed && `${formatCount(shown.length, 'signal')} found`}
      </VisuallyHidden>
      <TrackedRows
        signals={shown}
        switches={switches}
        moments={moments}
        hasCredits={value.creditMicros > 0}
      />
      {shown.length === 0 && <div className={classes['nothing']}>{nothing}</div>}
    </>
  );
}
