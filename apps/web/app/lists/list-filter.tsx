import { listRunFilters, listSourceFilters } from '@swift-wing/shared';
import { Button, Checkbox, Popover } from '@swift-wing/ui';
import { useId } from 'react';
import type { ReactNode } from 'react';
import { formatCount } from '../format-count.ts';
import classes from './list-filter.module.css';
import { countFilters, listFilterLabels, toggleFilter } from './list-view.ts';
import type { ListViewState } from './use-list-view.ts';

function FilterGroup({ title, children }: { title: string; children: ReactNode }) {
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

export function ListFilter({ change, view }: Pick<ListViewState, 'change' | 'view'>) {
  const count = countFilters(view);
  return (
    <Popover
      trigger={
        <Button variant="quiet" icon="filter" isActive={count > 0}>
          {count === 0 ? 'Filter' : formatCount(count, 'filter')}
        </Button>
      }
    >
      <FilterGroup title="Made from">
        {listSourceFilters.map((source) => (
          <Checkbox
            key={source}
            label={listFilterLabels.source[source]}
            checked={view.source.includes(source)}
            onChange={(isChosen) =>
              void change({ source: toggleFilter(view.source, source, isChosen) })
            }
          />
        ))}
      </FilterGroup>
      <FilterGroup title="Last run">
        {listRunFilters.map((run) => (
          <Checkbox
            key={run}
            label={listFilterLabels.run[run]}
            checked={view.run.includes(run)}
            onChange={(isChosen) => void change({ run: toggleFilter(view.run, run, isChosen) })}
          />
        ))}
      </FilterGroup>
      <div>
        <Button disabled={count === 0} onClick={() => void change({ source: [], run: [] })}>
          Clear
        </Button>
      </div>
    </Popover>
  );
}
