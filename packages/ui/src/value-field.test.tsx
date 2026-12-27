import { fireEvent, screen } from '@testing-library/react';
import { useState } from 'react';
import { expect, test, vi } from 'vitest';
import { renderUi } from '../tests/render-ui.tsx';
import { TextArea } from './text-area.tsx';
import { ValueField } from './value-field.tsx';

const states = [
  { value: 'empty', label: 'Empty' },
  { value: 'verified', label: 'Verified' },
];

function Value({ onState }: { onState: (state: string) => void }) {
  const [state, setState] = useState<string | null>('empty');
  const [texts, setTexts] = useState<string[]>([]);
  return (
    <ValueField
      label="Rule 1, value"
      states={states}
      state={state}
      texts={texts}
      onChooseState={(next) => {
        onState(next);
        setState(next);
        setTexts([]);
      }}
      onChangeTexts={(next) => {
        setState(null);
        setTexts(next);
      }}
    />
  );
}

function type(text: string) {
  const field = screen.getByLabelText('Rule 1, value', { selector: 'input' });
  field.focus();
  fireEvent.change(field, { target: { value: text } });
  fireEvent.keyDown(field, { key: 'Enter' });
}

test('typed values take the place of a listed one, and can be removed', () => {
  renderUi(<Value onState={vi.fn()} />);
  expect(screen.queryByRole('option', { name: 'Empty', hidden: true })).toBeNull();

  type('Owner');
  type('Founder');
  expect(screen.getByRole('option', { name: 'Empty', hidden: true }).isConnected).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Remove Owner' }));

  expect(screen.queryByText('Owner')).toBeNull();
  expect(screen.getByText('Founder').isConnected).toBe(true);
});

test('typing the name of a listed value chooses it', () => {
  const choose = vi.fn();
  renderUi(<Value onState={choose} />);
  type('verified');
  expect(choose).toHaveBeenCalledWith('verified');
});

test('a text area shows what is wrong', () => {
  renderUi(<TextArea label="Message" error="Write a message" />);
  const field = screen.getByRole('textbox', { name: 'Message' });
  expect(field.getAttribute('aria-invalid')).toBe('true');
  expect(screen.getByText('Write a message').isConnected).toBe(true);
});
