import type { ColumnOutput, EnrichmentOptions, InputChoice } from '@swift-wing/shared';
import { useState } from 'react';
import { useNavigate, useRevalidator } from 'react-router';
import { useList } from '../list-context.tsx';
import { sendListCommand } from '../store/list-api.ts';
import { guessInput, listInputColumns } from './describe-options.ts';
import type { ColumnOption } from './describe-options.ts';

type Choices = Partial<Record<InputChoice, string>>;

function readInputs(
  { inputs }: ColumnOption,
  read: (input: InputChoice) => string | null,
): Choices | null {
  const chosen: Choices = {};
  for (const input of inputs) {
    const columnId = read(input);
    if (columnId === null) {
      return null;
    }
    chosen[input] = columnId;
  }
  return chosen;
}

export function useNewColumn(options: EnrichmentOptions) {
  const { addressOf, listId, store } = useList();
  const navigate = useNavigate();
  const { revalidate } = useRevalidator();
  const [wanted, setWanted] = useState<string | null>(null);
  const [choices, setChoices] = useState<Choices>({});
  const [isChecked, setIsChecked] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const chosen = options.options.find(({ isTaken, output }) => !isTaken && output === wanted);

  const read = (input: InputChoice) => {
    const columns = chosen === undefined ? [] : listInputColumns(options, chosen.output, input);
    const picked = columns.find(({ id }) => id === choices[input]);
    return picked?.id ?? guessInput(columns, input);
  };

  async function add({ inputs, output }: { inputs: Choices; output: ColumnOutput }) {
    setIsBusy(true);
    setProblem(null);
    const { error, value } = await sendListCommand(listId, {
      intent: 'add-column',
      output,
      inputs,
    });
    await store.refresh();
    if (value === undefined) {
      setProblem(error);
      setIsBusy(false);
      await revalidate();
      return;
    }
    await navigate(addressOf(`/run/${value.columnId}`), { preventScrollReset: true });
  }

  return {
    chosen,
    isBusy,
    isChecked,
    problem,
    read,
    send() {
      const inputs = chosen === undefined ? null : readInputs(chosen, read);
      setIsChecked(true);
      if (chosen === undefined || inputs === null) {
        return false;
      }
      void add({ inputs, output: chosen.output });
      return true;
    },
    choose: (output: string) => {
      setWanted(output);
      setIsChecked(false);
      setProblem(null);
    },
    leave: () => {
      setWanted(null);
    },
    chooseInput: (input: InputChoice, columnId: string) => {
      setChoices((current) => ({ ...current, [input]: columnId }));
    },
  };
}

export type NewColumn = ReturnType<typeof useNewColumn>;
