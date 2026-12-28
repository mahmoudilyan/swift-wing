import { longestCellValue } from '@swift-wing/shared';
import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { useStableCallback } from '../../use-stable-callback.ts';
import classes from './cell-editor.module.css';

export type EditEnd = 'below' | 'right' | 'left' | 'stay';

type CellEditorProps = {
  label: string;
  value: string;
  problem: string | null;
  isFocused: boolean;
  onCancel: () => void;
  onSave: (value: string, end: EditEnd) => void;
};

const tooLong = 'Use 5,000 characters or fewer.';

function addLine(field: HTMLTextAreaElement) {
  field.setRangeText('\n', field.selectionStart, field.selectionEnd, 'end');
  return field.value;
}

function findEnd({ key, shiftKey }: KeyboardEvent): EditEnd | null {
  if (key === 'Enter') {
    return 'below';
  }
  if (key === 'Tab') {
    return shiftKey ? 'left' : 'right';
  }
  return null;
}

export function CellEditor({
  label,
  value,
  problem,
  isFocused,
  onCancel,
  onSave,
}: CellEditorProps) {
  const id = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const isDone = useRef(false);
  const [text, setText] = useState(value);
  const [warning, setWarning] = useState<string | null>(null);
  const message = warning ?? problem;

  const focusOnOpen = useStableCallback(() => {
    if (isFocused && field.current !== null) {
      field.current.focus({ preventScroll: true });
      field.current.setSelectionRange(value.length, value.length);
    }
  });
  useEffect(() => {
    focusOnOpen();
  }, [focusOnOpen]);

  function save(end: EditEnd) {
    if (text.length > longestCellValue) {
      setWarning(tooLong);
      return;
    }
    isDone.current = true;
    onSave(text, end);
  }

  function handleKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    event.stopPropagation();
    if (event.nativeEvent.isComposing) {
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      isDone.current = true;
      onCancel();
      return;
    }
    if (event.key === 'Enter' && event.altKey) {
      event.preventDefault();
      setText(addLine(event.currentTarget));
      return;
    }
    const end = findEnd(event);
    if (end !== null) {
      event.preventDefault();
      save(end);
    }
  }

  return (
    <div className={classes['root']}>
      <textarea
        ref={field}
        rows={Math.min(8, text.split('\n').length)}
        aria-label={label}
        aria-invalid={message === null ? undefined : true}
        aria-describedby={message === null ? undefined : id}
        className={classes['field']}
        value={text}
        onChange={(event) => {
          setText(event.currentTarget.value);
          setWarning(null);
        }}
        onKeyDown={handleKey}
        onBlur={() => {
          if (!isDone.current && (text !== value || problem === null)) {
            save('stay');
          }
        }}
      />
      {message !== null && (
        <p id={id} role="alert" className={classes['message']}>
          {message}
        </p>
      )}
    </div>
  );
}
