import { SearchField } from '@swift-wing/ui';
import { useEffect, useRef, useState } from 'react';
import { useList } from '../list-context.tsx';

const settlePause = 300;

type LeadSearchProps = { placeholder: string; className: string | undefined };

export function LeadSearch({ placeholder, className }: LeadSearchProps) {
  const { changeView, state, view } = useList();
  const [text, setText] = useState(view.search);
  const [seen, setSeen] = useState(view.search);
  const [isTyping, setIsTyping] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  if (seen !== view.search) {
    setSeen(view.search);
    if (!isTyping && text.trim() !== view.search) {
      setText(view.search);
    }
  }

  useEffect(
    () => () => {
      clearTimeout(timer.current);
    },
    [],
  );

  function search(next: string) {
    setText(next);
    setIsTyping(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(
      () => {
        setIsTyping(false);
        changeView((current) => ({ ...current, search: next.trim() }));
      },
      next === '' ? 0 : settlePause,
    );
  }

  return (
    <div
      role="search"
      className={className}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && text !== '') {
          event.preventDefault();
          event.stopPropagation();
          search('');
        }
      }}
    >
      <SearchField
        label="Search leads"
        placeholder={placeholder}
        value={text}
        onChange={search}
        disabled={state.head.leadCount === 0}
      />
    </div>
  );
}
