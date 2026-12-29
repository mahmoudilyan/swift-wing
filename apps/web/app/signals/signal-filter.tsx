import { signalSources, signalStates } from '@swift-wing/shared';
import type { SignalFeed, SignalFilter } from '@swift-wing/shared';
import { Button, ChoiceRow, Popover } from '@swift-wing/ui';
import { useId } from 'react';
import type { ReactNode } from 'react';
import { formatCount } from '../format-count.ts';
import classes from './signal-filter.module.css';
import { signalFilterLabels, toggleSignalFilter } from './signal-view.ts';

type FilterPopoverProps = { children: ReactNode; count: number };

export function FilterPopover({ children, count }: FilterPopoverProps) {
  const trigger = (
    <Button variant="quiet" icon="filter" isActive={count > 0}>
      {count === 0 ? 'Filter' : formatCount(count, 'filter')}
    </Button>
  );
  return <Popover trigger={trigger}>{children}</Popover>;
}

export function FilterGroup({ children, title }: { children: ReactNode; title: string }) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className={classes['group']}>
      <span id={id} className={classes['title']}>
        {title}
      </span>
      {children}
    </div>
  );
}

type SignalFilterProps = {
  counts: SignalFeed['counts'];
  filters: readonly SignalFilter[];
  onChange: (filters: SignalFilter[]) => void;
};

const rareFilters: readonly SignalFilter[] = ['link', 'job_post', 'news', 'calendly'];

export function SignalFilterMenu({ counts, filters, onChange }: SignalFilterProps) {
  const isShown = (filter: SignalFilter) =>
    !rareFilters.includes(filter) || counts[filter] > 0 || filters.includes(filter);
  const renderChoice = (filter: SignalFilter) => (
    <ChoiceRow
      key={filter}
      label={signalFilterLabels[filter]}
      count={counts[filter]}
      checked={filters.includes(filter)}
      onChange={(isChosen) => {
        onChange(toggleSignalFilter(filters, filter, isChosen));
      }}
    />
  );
  return (
    <FilterPopover count={filters.length}>
      <FilterGroup title="Came from">{signalSources.filter(isShown).map(renderChoice)}</FilterGroup>
      <FilterGroup title="What Swiftwing did">
        {signalStates.filter(isShown).map(renderChoice)}
      </FilterGroup>
    </FilterPopover>
  );
}
