import { useId } from 'react';
import type { KeyboardEvent } from 'react';
import classes from './column-choices.module.css';
import { Icon } from './icon.tsx';
import { flag } from './flag.ts';
import type { Optional } from './optional.ts';

export type ColumnChoice = { value: string; name: string; note: string; price: string | null };
export type ColumnGroup = { name: string; choices: readonly ColumnChoice[] } & Optional<{
  isNameHidden: boolean;
}>;

export type ColumnChoicesProps = {
  groups: readonly ColumnGroup[];
  onChoose: (value: string) => void;
};

const moves: Record<string, (index: number, count: number) => number> = {
  ArrowDown: (index, count) => Math.min(index + 1, count - 1),
  ArrowUp: (index) => Math.max(index - 1, 0),
  Home: () => 0,
  End: (_index, count) => count - 1,
};

function moveFocus(event: KeyboardEvent<HTMLElement>) {
  const move = moves[event.key];
  const buttons = [...event.currentTarget.querySelectorAll('button')];
  const index = buttons.findIndex((button) => button === event.target);
  if (move === undefined || index === -1) {
    return;
  }
  event.preventDefault();
  buttons[move(index, buttons.length)]?.focus();
}

function ChoiceWords({ name, note }: Pick<ColumnChoice, 'name' | 'note'>) {
  return (
    <span className={classes['words']}>
      <span className={classes['name']}>{name}</span>
      <span className={classes['note']}>{note}</span>
    </span>
  );
}

function Choice({
  choice: { name, note, price, value },
  onChoose,
}: {
  choice: ColumnChoice;
  onChoose: (value: string) => void;
}) {
  if (price === null) {
    return (
      <div className={classes['row']} data-unavailable="">
        <ChoiceWords name={name} note={note} />
      </div>
    );
  }
  return (
    <button
      type="button"
      className={classes['row']}
      data-choice={value}
      onClick={() => {
        onChoose(value);
      }}
    >
      <ChoiceWords name={name} note={note} />
      <span className={classes['end']}>
        {price}
        <Icon name="chevron-right" />
      </span>
    </button>
  );
}

function Group({
  group: { choices, isNameHidden, name },
  onChoose,
}: {
  group: ColumnGroup;
  onChoose: (value: string) => void;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <h3 id={id} className={classes['group']} data-hidden={flag(isNameHidden)}>
        {name}
      </h3>
      <ul className={classes['list']}>
        {choices.map((choice) => (
          <li key={choice.value}>
            <Choice choice={choice} onChoose={onChoose} />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ColumnChoices({ groups, onChoose }: ColumnChoicesProps) {
  return (
    <div className={classes['root']} onKeyDown={moveFocus}>
      {groups.map((group) => (
        <Group key={group.name} group={group} onChoose={onChoose} />
      ))}
    </div>
  );
}
