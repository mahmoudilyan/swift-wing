import { adPlatforms, platformLabels } from '@swift-wing/shared';
import { Popover } from '@mantine/core';
import { Button, ChoiceRow } from '@swift-wing/ui';
import { useState } from 'react';
import classes from './audience-filter.module.css';
import { statusGroupLabels, statusGroups } from './audience-rows.ts';
import type { AudienceFilter } from './audience-rows.ts';

type GroupProps<Value extends string> = {
  title: string;
  chosen: readonly Value[];
  labels: Record<Value, string>;
  onChange: (chosen: Value[]) => void;
  values: readonly Value[];
};

function FilterGroup<Value extends string>({
  title,
  chosen,
  labels,
  onChange,
  values,
}: GroupProps<Value>) {
  return (
    <fieldset className={classes['group']}>
      <legend>{title}</legend>
      {values.map((value) => (
        <ChoiceRow
          key={value}
          label={labels[value]}
          checked={chosen.includes(value)}
          onChange={(isChosen) => {
            onChange(isChosen ? [...chosen, value] : chosen.filter((other) => other !== value));
          }}
        />
      ))}
    </fieldset>
  );
}

type FilterButtonProps = {
  filter: AudienceFilter;
  onChange: (filter: AudienceFilter) => void;
};

export function FilterButton({ filter, onChange }: FilterButtonProps) {
  const [isOpen, setIsOpen] = useState(false);
  const count = filter.platforms.length + filter.statuses.length;
  return (
    <Popover
      opened={isOpen}
      onChange={setIsOpen}
      position="bottom-start"
      offset={4}
      trapFocus
      returnFocus
      withRoles
      transitionProps={{ duration: 0 }}
      classNames={{ dropdown: classes['dropdown'] }}
    >
      <Popover.Target>
        <Button
          variant="quiet"
          icon="filter"
          isActive={count > 0}
          onClick={() => {
            setIsOpen((wasOpen) => !wasOpen);
          }}
        >
          {count === 0 ? 'Filter' : `Filter, ${count} on`}
        </Button>
      </Popover.Target>
      <Popover.Dropdown aria-label="Filter">
        <FilterGroup
          title="Sent to"
          values={adPlatforms}
          labels={platformLabels}
          chosen={filter.platforms}
          onChange={(platforms) => {
            onChange({ ...filter, platforms });
          }}
        />
        <FilterGroup
          title="Status"
          values={statusGroups}
          labels={statusGroupLabels}
          chosen={filter.statuses}
          onChange={(statuses) => {
            onChange({ ...filter, statuses });
          }}
        />
        <Button
          disabled={count === 0}
          staysFocusable
          onClick={() => {
            onChange({ ...filter, platforms: [], statuses: [] });
          }}
        >
          Clear filter
        </Button>
      </Popover.Dropdown>
    </Popover>
  );
}
