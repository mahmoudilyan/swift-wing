import { SearchField } from '@swift-wing/ui';
import { useEffect, useRef, useState } from 'react';
import classes from './typed-search.module.css';

const settlePause = 250;

type TypedSearchProps = { label: string; search: string; onSearch: (search: string) => void };

export function TypedSearch({ label, onSearch, search }: TypedSearchProps) {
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
      <SearchField label={label} placeholder={label} value={text} onChange={change} />
    </div>
  );
}
