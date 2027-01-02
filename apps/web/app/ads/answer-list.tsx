import type { TickNeeds } from '@swift-wing/shared';
import { Button } from '@swift-wing/ui';
import { useId, useState } from 'react';
import { formatNumber } from '../format-count.ts';
import classes from './answer-list.module.css';
import { describeAnswerCount } from './describe-ticks.ts';

const shownAtFirst = 5;

type AnswerListProps = { answers: TickNeeds['answers']; canBeNew: boolean };

export function AnswerList({ answers, canBeNew }: AnswerListProps) {
  const titleId = useId();
  const listId = useId();
  const [choice, setChoice] = useState<boolean>();
  const hidden = answers.slice(shownAtFirst);
  const isOpen = choice ?? (canBeNew && hidden.some(({ isNew }) => isNew));
  return (
    <div className={classes['root']}>
      <p id={titleId} className={classes['title']}>
        How they agreed
      </p>
      <div
        id={listId}
        role="region"
        aria-labelledby={titleId}
        tabIndex={0}
        className={classes['box']}
      >
        <ul className={classes['list']}>
          {(isOpen ? answers : answers.slice(0, shownAtFirst)).map(({ count, how, isNew }) => (
            <li key={how} className={classes['answer']}>
              <bdi className={classes['how']}>{how}</bdi>, {describeAnswerCount(count)}
              {canBeNew && isNew && <strong className={classes['new']}> new</strong>}
            </li>
          ))}
        </ul>
      </div>
      {hidden.length > 0 && (
        <div>
          <Button
            variant="quiet"
            aria-expanded={isOpen}
            aria-controls={listId}
            onClick={() => {
              setChoice(!isOpen);
            }}
          >
            {isOpen ? 'Show fewer' : `and ${formatNumber(hidden.length)} more`}
          </Button>
        </div>
      )}
    </div>
  );
}
