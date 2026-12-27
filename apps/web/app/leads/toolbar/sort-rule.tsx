import { Button, SelectField } from '@swift-wing/ui';
import { useList } from '../list-context.tsx';
import classes from './view-rules.module.css';

const directions = [
  { value: 'asc', label: 'A to Z' },
  { value: 'desc', label: 'Z to A' },
];

export function SortRule() {
  const { changeView, state, view } = useList();
  const { sort } = view;
  const { columns } = state.head;
  return (
    <div className={classes['root']}>
      <div className={classes['rule']}>
        <div className={classes['column']}>
          <SelectField
            label="Sort by"
            isLabelHidden
            placeholder="Choose a column"
            options={columns.map(({ key, name }) => ({ value: String(key), label: name }))}
            value={sort === null ? null : String(sort.key)}
            onChange={(value) => {
              changeView((current) => ({
                ...current,
                sort: { key: Number(value), direction: current.sort?.direction ?? 'asc' },
              }));
            }}
          />
        </div>
        <div className={classes['operator']}>
          <SelectField
            label="Order"
            isLabelHidden
            disabled={sort === null}
            options={directions}
            value={sort?.direction ?? 'asc'}
            onChange={(value) => {
              changeView((current) => ({
                ...current,
                sort:
                  current.sort === null
                    ? null
                    : { ...current.sort, direction: value === 'desc' ? 'desc' : 'asc' },
              }));
            }}
          />
        </div>
      </div>
      <div className={classes['actions']}>
        <Button
          variant="quiet"
          disabled={sort === null}
          onClick={() => {
            changeView((current) => ({ ...current, sort: null }));
          }}
        >
          Clear sort
        </Button>
      </div>
    </div>
  );
}
