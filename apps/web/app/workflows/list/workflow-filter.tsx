import { workflowFilterSchema } from '@swift-wing/shared';
import type { WorkflowFilter as FilterState } from '@swift-wing/shared';
import { Button, ChoiceRow, Popover } from '@swift-wing/ui';
import { formatCount } from '../../format-count.ts';
import classes from './workflow-list.module.css';

type WorkflowFilterProps = {
  states: readonly FilterState[];
  onChange: (states: FilterState[]) => void;
};

const labels: Record<FilterState, string> = { on: 'On', off: 'Off', failed: 'Failed' };

export function WorkflowFilter({ onChange, states }: WorkflowFilterProps) {
  return (
    <Popover
      width={184}
      trigger={
        <Button variant="quiet" icon="filter" isActive={states.length > 0}>
          {states.length === 0 ? 'Filter' : formatCount(states.length, 'filter')}
        </Button>
      }
    >
      <h2 className={classes['filterTitle']}>Filter workflows</h2>
      <div className={classes['choices']}>
        {workflowFilterSchema.options.map((state) => (
          <ChoiceRow
            key={state}
            label={labels[state]}
            checked={states.includes(state)}
            onChange={(isChosen) => {
              onChange(
                workflowFilterSchema.options.filter((option) =>
                  option === state ? isChosen : states.includes(option),
                ),
              );
            }}
          />
        ))}
      </div>
    </Popover>
  );
}
