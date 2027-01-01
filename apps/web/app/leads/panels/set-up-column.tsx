import type { EnrichmentOptions, InputChoice } from '@swift-wing/shared';
import {
  Button,
  FactList,
  FactRow,
  Notice,
  PanelSection,
  SelectField,
  SidePanel,
} from '@swift-wing/ui';
import { useList } from '../list-context.tsx';
import {
  describeHandling,
  describeLeftOut,
  describeMost,
  describeNameSource,
  describeOutput,
  describeWithoutAnswer,
  findFilledColumn,
  listInputColumns,
  nameOutput,
} from './describe-options.ts';
import type { ColumnOption } from './describe-options.ts';
import classes from './panel.module.css';
import type { NewColumn } from './use-new-column.ts';

const inputLabels: Record<InputChoice, string> = {
  name: 'Take the name from',
  company: 'Take the company from',
  domain: 'Take the website from',
  linkedin_url: 'Take the LinkedIn profile from',
};

type SetUpColumnProps = {
  options: EnrichmentOptions;
  option: ColumnOption;
  column: NewColumn;
  onBack: () => void;
  onClose: () => void;
};

function InputFields({
  options,
  option: { inputs, output },
  column: { chooseInput, isChecked, read },
}: Pick<SetUpColumnProps, 'column' | 'option' | 'options'>) {
  const filled = findFilledColumn(options, output);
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
              chooseInput(input, columnId);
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

export function SetUpColumn({ options, option, column, onBack, onClose }: SetUpColumnProps) {
  const { isLive } = useList().state.head;
  const { isBusy, problem } = column;
  const { output, withoutAnswerMicros } = option;
  const leftOut = describeLeftOut(option);
  const withoutAnswer = describeWithoutAnswer(withoutAnswerMicros);
  const handling = describeHandling(output);
  const most = describeMost(option);

  return (
    <SidePanel title={nameOutput(output)} note={describeOutput(output)} onClose={onClose}>
      <form
        aria-busy={isBusy}
        onSubmit={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          if (!column.send()) {
            requestAnimationFrame(() => {
              form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
            });
          }
        }}
      >
        <InputFields options={options} option={option} column={column} />
        <PanelSection>
          <FactList>
            <FactRow name="Most for one lead" isTotal>
              {most}
            </FactRow>
          </FactList>
        </PanelSection>
        <PanelSection>
          {problem !== null && (
            <div className={classes['notice']}>
              <Notice isAnnounced title={problem} />
            </div>
          )}
          {leftOut !== null && <p className={classes['note']}>{leftOut}</p>}
          {withoutAnswer !== null && <p className={classes['note']}>{withoutAnswer}</p>}
          {handling !== null && <p className={classes['note']}>{handling}</p>}
          <p className={classes['note']}>
            {most === 'Free'
              ? 'Adding the column and running it are both free.'
              : 'Adding the column is free. Credits are used when you run it.'}
          </p>
          <div className={classes['buttons']}>
            <Button type="submit" variant="primary" isBusy={isBusy} disabled={isLive}>
              {isBusy ? 'Adding' : 'Add column'}
            </Button>
            <Button onClick={onBack}>Back to columns</Button>
          </div>
        </PanelSection>
      </form>
    </SidePanel>
  );
}
