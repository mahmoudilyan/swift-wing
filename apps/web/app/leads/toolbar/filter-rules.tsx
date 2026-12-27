import { leadFilterOperators, leadFilterStatuses, maximumFilters } from '@swift-wing/shared';
import type { ListColumn } from '@swift-wing/shared';
import { Button, IconButton, SelectField, TextField } from '@swift-wing/ui';
import { useEffect, useRef, useState } from 'react';
import { useList } from '../list-context.tsx';
import {
  changeColumn,
  changeOperator,
  listOperators,
  needsValue,
  operatorLabels,
  readRules,
  statusLabels,
  writeRules,
} from '../view-rules.ts';
import type { DraftRule } from '../view-rules.ts';
import classes from './view-rules.module.css';

const settlePause = 300;

type RuleProps = {
  rule: DraftRule;
  position: number;
  columns: readonly ListColumn[];
  onChange: (rule: DraftRule) => void;
  onRemove: () => void;
};

function RuleValueField({ rule, onChange }: Pick<RuleProps, 'onChange' | 'rule'>) {
  if (!needsValue(rule.operator)) {
    return <span className={classes['value']} />;
  }
  return (
    <div className={classes['value']}>
      {rule.operator === 'status_is' ? (
        <SelectField
          label="Status"
          isLabelHidden
          options={leadFilterStatuses.map((value) => ({ value, label: statusLabels[value] }))}
          value={rule.value}
          onChange={(value) => {
            onChange({ ...rule, value });
          }}
        />
      ) : (
        <TextField
          label="Value"
          aria-label="Value"
          placeholder="Value"
          value={rule.value}
          onChange={(event) => {
            onChange({ ...rule, value: event.currentTarget.value });
          }}
        />
      )}
    </div>
  );
}

function Rule({ rule, position, columns, onChange, onRemove }: RuleProps) {
  const column = columns.find(({ key }) => key === rule.key);
  return (
    <div role="group" aria-label={`Rule ${position + 1}`} className={classes['rule']}>
      <div className={classes['column']}>
        <SelectField
          label="Column"
          isLabelHidden
          options={columns.map(({ key, name }) => ({ value: String(key), label: name }))}
          value={column === undefined ? null : String(rule.key)}
          placeholder="Deleted column"
          onChange={(value) => {
            const next = columns.find(({ key }) => String(key) === value);
            if (next !== undefined) {
              onChange(changeColumn(rule, next));
            }
          }}
        />
      </div>
      <div className={classes['operator']}>
        <SelectField
          label="Comparison"
          isLabelHidden
          options={listOperators(column ?? { kind: 'text' }).map((value) => ({
            value,
            label: operatorLabels[value],
          }))}
          value={rule.operator}
          onChange={(value) => {
            const operator = leadFilterOperators.find((known) => known === value);
            if (operator !== undefined) {
              onChange(changeOperator(rule, operator));
            }
          }}
        />
      </div>
      <RuleValueField rule={rule} onChange={onChange} />
      <span className={classes['remove']}>
        <IconButton icon="cross" label={`Remove rule ${position + 1}`} onClick={onRemove} />
      </span>
    </div>
  );
}

function useDraftRules(startColumn: ListColumn | null) {
  const { changeView, state, view } = useList();
  const { columns } = state.head;
  const first = startColumn ?? columns[0];
  const [rules, setRules] = useState<readonly DraftRule[]>(() => {
    const saved = readRules(view.filters);
    const isNeeded = saved.length === 0 || startColumn !== null;
    return isNeeded && first !== undefined && saved.length < maximumFilters
      ? [...saved, { id: saved.length, key: first.key, operator: 'contains', value: '' }]
      : saved;
  });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(
    () => () => {
      clearTimeout(timer.current);
    },
    [],
  );

  function apply(next: readonly DraftRule[], pause: number) {
    setRules(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      changeView((current) => ({ ...current, filters: writeRules(next) }));
    }, pause);
  }

  return {
    columns,
    rules,
    change: (changed: DraftRule) => {
      apply(
        rules.map((rule) => (rule.id === changed.id ? changed : rule)),
        settlePause,
      );
    },
    remove: (id: number) => {
      apply(
        rules.filter((rule) => rule.id !== id),
        0,
      );
    },
    add: () => {
      if (first !== undefined) {
        const id = Math.max(-1, ...rules.map((rule) => rule.id)) + 1;
        setRules([...rules, { id, key: first.key, operator: 'contains', value: '' }]);
      }
    },
    clear: () => {
      apply([], 0);
    },
  };
}

export function FilterRules({ startColumn }: { startColumn: ListColumn | null }) {
  const { add, change, clear, columns, remove, rules } = useDraftRules(startColumn);
  return (
    <div className={classes['root']}>
      {rules.length === 0 && <p className={classes['note']}>Every lead is shown.</p>}
      {rules.map((rule, position) => (
        <Rule
          key={rule.id}
          rule={rule}
          position={position}
          columns={columns}
          onChange={change}
          onRemove={() => {
            remove(rule.id);
          }}
        />
      ))}
      <div className={classes['actions']}>
        <Button
          variant="quiet"
          icon="plus"
          disabled={rules.length >= maximumFilters || columns.length === 0}
          onClick={add}
        >
          Add rule
        </Button>
        <Button variant="quiet" disabled={rules.length === 0} onClick={clear}>
          Clear all
        </Button>
      </div>
    </div>
  );
}
