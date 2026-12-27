import { longestCellValue } from '@swift-wing/shared';
import type { Lead, ListColumn } from '@swift-wing/shared';
import { Button, Notice, TextField } from '@swift-wing/ui';
import { useEffect, useId, useState } from 'react';
import { isLookingUp, readCell, readValue } from '../describe-cell.ts';
import { useList } from '../list-context.tsx';
import classes from './phone-lead.module.css';

type EditValuesProps = { lead: Lead; onDone: () => void };

function listChanges(
  lead: Lead,
  columns: readonly ListColumn[],
  texts: ReadonlyMap<string, string>,
) {
  return columns.flatMap((column) => {
    const text = texts.get(column.id);
    return text === undefined || text === readValue(lead, column) ? [] : [{ column, text }];
  });
}

export function EditValues({ lead, onDone }: EditValuesProps) {
  const { state, store } = useList();
  const { columns } = state.head;
  const id = useId();
  const [texts, setTexts] = useState<ReadonlyMap<string, string>>(new Map());
  const [failed, setFailed] = useState<string[]>([]);
  const [isBusy, setIsBusy] = useState(false);
  const isTooLong = [...texts.values()].some((text) => text.length > longestCellValue);

  useEffect(() => {
    document.getElementById(id)?.querySelector<HTMLElement>('input:enabled')?.focus();
  }, [id]);

  async function save() {
    if (isTooLong) {
      return;
    }
    setIsBusy(true);
    const answers = await Promise.all(
      listChanges(lead, columns, texts).map(async ({ column, text }) => {
        const isSaved = await store.saveCell({ leadId: lead.id, columnId: column.id, value: text });
        if (!isSaved) {
          store.dropDraft(lead.id, column.id);
        }
        return isSaved ? [] : [column.name];
      }),
    );
    const names = answers.flat();
    if (names.length === 0) {
      onDone();
      return;
    }
    setFailed(names);
    setIsBusy(false);
  }

  return (
    <form
      id={id}
      className={classes['form']}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      {failed.length > 0 && (
        <Notice tone="failed" title={`${failed.join(', ')} not saved`}>
          Check your connection and save again.
        </Notice>
      )}
      {columns.map((column) => {
        const text = texts.get(column.id) ?? readValue(lead, column);
        const isLocked = isLookingUp(readCell(lead, column));
        return (
          <TextField
            key={column.id}
            label={column.name}
            value={text}
            autoComplete="off"
            disabled={isLocked}
            note={isLocked ? 'A run is looking this up.' : undefined}
            error={text.length > longestCellValue ? 'Use 5,000 characters or fewer.' : undefined}
            onChange={(event) => {
              const { value } = event.currentTarget;
              setTexts((current) => new Map(current).set(column.id, value));
            }}
          />
        );
      })}
      <div className={classes['formButtons']}>
        <Button type="submit" variant="primary" size="form" isWide isBusy={isBusy}>
          {isBusy ? 'Saving' : 'Save'}
        </Button>
        <Button variant="quiet" size="form" isWide onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
