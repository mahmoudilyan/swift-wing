import { longestCellValue } from '@swift-wing/shared';
import type { Lead, ListColumn } from '@swift-wing/shared';
import { Button, Notice, TextField } from '@swift-wing/ui';
import { useEffect, useId, useState } from 'react';
import { isLookingUp, readCell, readValue } from '../describe-cell.ts';
import { describeAgreementEdit, mergeValue } from '../describe-agreement.ts';
import { keepFocus } from '../keep-focus.ts';
import { useList } from '../list-context.tsx';
import { saveFailure } from '../store/create-list-store.ts';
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
  const { say, state, store } = useList();
  const { columns } = state.head;
  const id = useId();
  const [texts, setTexts] = useState<ReadonlyMap<string, string>>(new Map());
  const [problems, setProblems] = useState<ReadonlyMap<string, string>>(new Map());
  const [isBusy, setIsBusy] = useState(false);
  const unsaved = columns.filter(({ id: columnId }) => problems.get(columnId) === saveFailure);
  const isTooLong = [...texts.values()].some((text) => text.length > longestCellValue);

  useEffect(() => keepFocus, []);
  useEffect(() => {
    document.getElementById(id)?.querySelector<HTMLElement>('input:enabled')?.focus();
  }, [id]);
  useEffect(() => {
    if (problems.size > 0) {
      document
        .getElementById(id)
        ?.querySelector<HTMLElement>('input[aria-invalid="true"]')
        ?.focus();
    }
  }, [id, problems]);

  async function save() {
    if (isTooLong) {
      return;
    }
    setIsBusy(true);
    const answers = await Promise.all(
      listChanges(lead, columns, texts).map(async ({ column, text }) => ({
        column,
        answer: await store.saveCell({ leadId: lead.id, columnId: column.id, value: text }),
      })),
    );
    const saved = answers.flatMap(({ answer, column }) =>
      answer.problem === undefined ? [{ ...answer, column }] : [],
    );
    const edited = saved.reduce(
      (all, { column, lead: fresh }) => mergeValue(all, column, fresh),
      lead,
    );
    for (const { column, isDateDeleted } of saved) {
      say(describeAgreementEdit({ lead: edited, column, columns, isDateDeleted }));
    }
    if (saved.length === answers.length) {
      onDone();
      return;
    }
    const refused = answers.flatMap(({ answer, column }): [string, string][] =>
      answer.problem === undefined ? [] : [[column.id, answer.problem]],
    );
    for (const [columnId] of refused) {
      store.dropDraft(lead.id, columnId);
    }
    setProblems(new Map(refused));
    setIsBusy(false);
  }

  function findProblem({ id: columnId }: ListColumn, text: string) {
    const problem = problems.get(columnId);
    return text.length > longestCellValue
      ? 'Use 5,000 characters or fewer.'
      : problem === saveFailure
        ? undefined
        : problem;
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
      {unsaved.length > 0 && (
        <Notice
          isAnnounced
          tone="failed"
          title={`${unsaved.map(({ name }) => name).join(', ')} not saved`}
        >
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
            error={findProblem(column, text)}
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
