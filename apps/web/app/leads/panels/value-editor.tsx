import { longestCellValue } from '@swift-wing/shared';
import { Button, TextField } from '@swift-wing/ui';
import { useEffect, useId, useState } from 'react';
import { useList } from '../list-context.tsx';
import { saveFailure } from '../store/create-list-store.ts';
import classes from './panel.module.css';

type ValueEditorProps = {
  label: string;
  leadId: string;
  columnId: string;
  value: string;
  onDone: () => void;
};

export function ValueEditor({ label, leadId, columnId, value, onDone }: ValueEditorProps) {
  const { store } = useList();
  const id = useId();
  const [text, setText] = useState(value);
  const [problem, setProblem] = useState<string>();
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    document.getElementById(id)?.focus();
  }, [id]);

  async function save() {
    if (text.length > longestCellValue) {
      setProblem('Use 5,000 characters or fewer.');
      return;
    }
    if (text === value) {
      onDone();
      return;
    }
    setIsBusy(true);
    const isSaved = await store.saveCell({ leadId, columnId, value: text });
    if (isSaved) {
      onDone();
      return;
    }
    store.dropDraft(leadId, columnId);
    setProblem(saveFailure);
    setIsBusy(false);
  }

  return (
    <form
      className={classes['editor']}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          onDone();
        }
      }}
    >
      <TextField
        id={id}
        label={label}
        value={text}
        autoComplete="off"
        onChange={(event) => {
          setText(event.currentTarget.value);
          setProblem(undefined);
        }}
        {...(problem === undefined ? {} : { error: problem })}
      />
      <div className={classes['buttons']}>
        <Button type="submit" isBusy={isBusy}>
          {isBusy ? 'Saving' : 'Save'}
        </Button>
        <Button variant="quiet" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
