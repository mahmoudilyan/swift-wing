import type { EnrichmentOptions, InputChoice, LookupOutput } from '@swift-wing/shared';
import { Button, Notice, OptionList, PanelSection, SelectField, SidePanel } from '@swift-wing/ui';
import { useEffect, useId, useState } from 'react';
import { useNavigate, useRevalidator } from 'react-router';
import { useList } from '../list-context.tsx';
import { sendListCommand } from '../store/list-api.ts';
import {
  describeNameSource,
  describeOption,
  findFilledColumn,
  guessInput,
  listInputColumns,
} from './describe-options.ts';
import classes from './panel.module.css';
import { useClosing } from './use-closing.ts';

const inputLabels: Record<InputChoice, string> = {
  name: 'Take the name from',
  company: 'Take the company from',
};

type Choices = Partial<Record<InputChoice, string>>;

type InputsProps = {
  options: EnrichmentOptions;
  output: LookupOutput;
  read: (input: InputChoice) => string | null;
  isChecked: boolean;
  onChoose: (input: InputChoice, columnId: string) => void;
};

function InputFields({ options, output, read, isChecked, onChoose }: InputsProps) {
  const filled = findFilledColumn(options, output);
  const inputs = options.options.find((option) => option.output === output)?.inputs ?? [];
  return (
    <PanelSection>
      {inputs.map((input) => {
        const value = read(input);
        const columns = listInputColumns(options, output, input);
        return (
          <SelectField
            key={input}
            look="form"
            label={inputLabels[input]}
            placeholder="Choose a column"
            options={columns.map(({ id, name }) => ({ value: id, label: name }))}
            value={value}
            note={input === 'name' ? describeNameSource(columns) : undefined}
            onChange={(columnId) => {
              onChoose(input, columnId);
            }}
            {...(isChecked && value === null ? { error: 'Choose a column.' } : {})}
          />
        );
      })}
      {filled !== undefined && (
        <p className={classes['note']}>
          {`Your ${filled.name} column gets the answers. What is already in it stays.`}
        </p>
      )}
    </PanelSection>
  );
}

function useNewColumn(options: EnrichmentOptions) {
  const { addressOf, listId, store } = useList();
  const navigate = useNavigate();
  const { revalidate } = useRevalidator();
  const [wanted, setWanted] = useState<string | null>(null);
  const [choices, setChoices] = useState<Choices>({});
  const [isChecked, setIsChecked] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const free = options.options.filter(({ isTaken }) => !isTaken);
  const chosen = free.find(({ output }) => output === wanted) ?? free[0];

  const read = (input: InputChoice) => {
    const columns = chosen === undefined ? [] : listInputColumns(options, chosen.output, input);
    const picked = columns.find(({ id }) => id === choices[input]);
    return picked?.id ?? guessInput(columns, input);
  };

  async function add() {
    setIsChecked(true);
    const [name, company] = [read('name'), read('company')];
    const needsName = chosen?.inputs.includes('name') === true;
    if (chosen === undefined || company === null || (needsName && name === null)) {
      return false;
    }
    setIsBusy(true);
    setProblem(null);
    const { error, value } = await sendListCommand(listId, {
      intent: 'add-column',
      output: chosen.output,
      inputs: { company, ...(needsName && name !== null ? { name } : {}) },
    });
    await store.refresh();
    if (value === undefined) {
      setProblem(error);
      setIsBusy(false);
      await revalidate();
      return true;
    }
    await navigate(addressOf(`/run/${value.columnId}`), { preventScrollReset: true });
    return true;
  }

  return {
    add,
    chosen,
    isBusy,
    isChecked,
    problem,
    read,
    choose: (output: string) => {
      setWanted(output);
      setIsChecked(false);
      setProblem(null);
    },
    chooseInput: (input: InputChoice, columnId: string) => {
      setChoices((current) => ({ ...current, [input]: columnId }));
    },
  };
}

type AddPartProps = {
  isBusy: boolean;
  isPossible: boolean;
  hasColumns: boolean;
  problem: string | null;
  onClose: () => void;
};

function AddPart({ hasColumns, isBusy, isPossible, onClose, problem }: AddPartProps) {
  const { isLive } = useList().state.head;
  return (
    <PanelSection>
      {problem !== null && (
        <div className={classes['notice']}>
          <Notice isAnnounced title={problem} />
        </div>
      )}
      {isPossible && (
        <p className={classes['note']}>
          {hasColumns
            ? 'Adding the column is free. Credits are used when you run it.'
            : 'This list has no columns to look up with. Import leads first.'}
        </p>
      )}
      <div className={classes['buttons']}>
        {isPossible && (
          <Button type="submit" variant="primary" isBusy={isBusy} disabled={!hasColumns || isLive}>
            {isBusy ? 'Adding' : 'Add column'}
          </Button>
        )}
        <Button onClick={onClose}>Cancel</Button>
      </div>
    </PanelSection>
  );
}

export function AddColumnPanel({ loaded }: { loaded: EnrichmentOptions }) {
  const id = useId();
  const close = useClosing();
  const column = useNewColumn(loaded);
  const { chosen, isBusy, problem } = column;
  const hasColumns = loaded.columns.length > 0;

  useEffect(() => {
    document
      .getElementById(id)
      ?.querySelector<HTMLElement>('input:checked, input:not(:disabled)')
      ?.focus({ preventScroll: true });
  }, [id]);

  return (
    <SidePanel title="Add enrichment column" note="Finds one value for every lead" onClose={close}>
      <form
        id={id}
        aria-busy={isBusy}
        onSubmit={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          void column.add().then((isSent) => {
            if (!isSent) {
              form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
            }
          });
        }}
      >
        <PanelSection title="What to find">
          <OptionList
            hasGaps
            label="What to find"
            options={loaded.options.map(describeOption)}
            value={chosen?.output ?? null}
            onChange={column.choose}
          />
          {chosen === undefined && (
            <p className={classes['note']}>This list has every enrichment column.</p>
          )}
        </PanelSection>
        {chosen !== undefined && hasColumns && (
          <InputFields
            options={loaded}
            output={chosen.output}
            read={column.read}
            isChecked={column.isChecked}
            onChoose={column.chooseInput}
          />
        )}
        <AddPart
          isBusy={isBusy}
          isPossible={chosen !== undefined}
          hasColumns={hasColumns}
          problem={problem}
          onClose={close}
        />
      </form>
    </SidePanel>
  );
}
