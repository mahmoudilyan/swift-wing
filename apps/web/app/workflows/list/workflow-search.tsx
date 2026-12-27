import { SearchField } from '@swift-wing/ui';
import { useEffect, useRef, useState } from 'react';
import classes from './workflow-list.module.css';

const settlePause = 250;

type WorkflowSearchProps = { search: string; onSearch: (search: string) => void };

export function WorkflowSearch({ onSearch, search }: WorkflowSearchProps) {
  const [text, setText] = useState(search);
  const [seen, setSeen] = useState(search);
  const [isTyping, setIsTyping] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  if (seen !== search) {
    setSeen(search);
    if (!isTyping && text.trim() !== search) {
      setText(search);
    }
  }

  useEffect(
    () => () => {
      clearTimeout(timer.current);
    },
    [],
  );

  function change(next: string) {
    setText(next);
    setIsTyping(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(
      () => {
        setIsTyping(false);
        onSearch(next.trim());
      },
      next === '' ? 0 : settlePause,
    );
  }

  return (
    <div role="search" className={classes['search']}>
      <SearchField
        label="Search workflows"
        placeholder="Search workflows"
        value={text}
        onChange={change}
      />
    </div>
  );
}
