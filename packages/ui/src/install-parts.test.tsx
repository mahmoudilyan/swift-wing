import { act, fireEvent, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { renderUi } from '../tests/render-ui.tsx';
import { Button } from './button.tsx';
import { CheckList, CheckRow } from './check-row.tsx';
import type { CheckState } from './check-row.tsx';
import { CodeBlock } from './code-block.tsx';
import { TextListField } from './text-list-field.tsx';

const code = '<script async src="https://app.example/signals.js"></script>';

afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, 'clipboard');
});

function offerClipboard(writeText: () => Promise<void>) {
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
}

async function press(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
  await act(async () => {
    await Promise.resolve();
  });
}

test('the whole code is copied, and the button goes back after two seconds', async () => {
  vi.useFakeTimers();
  const writeText = vi.fn(() => Promise.resolve());
  const onCopied = vi.fn();
  offerClipboard(writeText);
  renderUi(<CodeBlock label="Code" code={code} onCopied={onCopied} />);

  await press('Copy');
  expect(writeText).toHaveBeenCalledWith(code);
  expect(onCopied).toHaveBeenCalledOnce();
  expect(screen.getByRole('button', { name: 'Copied' }).isConnected).toBe(true);
  expect(screen.getByRole('status').textContent).toBe('Code: copied');

  act(() => {
    vi.advanceTimersByTime(2000);
  });
  expect(screen.getByRole('button', { name: 'Copy' }).isConnected).toBe(true);
  expect(screen.getByRole('status').textContent).toBe('');
});

test('the code is selected when it is pressed or cannot be copied', async () => {
  offerClipboard(() => Promise.reject(new Error('Not allowed')));
  renderUi(<CodeBlock label="Code" code={code} />);
  const block = screen.getByRole('group', { name: 'Code' });
  expect(block.hasAttribute('data-selected')).toBe(false);

  await press('Copy');
  expect(block.hasAttribute('data-selected')).toBe(true);
  expect(getSelection()?.toString()).toBe(code);

  act(() => {
    getSelection()?.removeAllRanges();
    document.dispatchEvent(new Event('selectionchange'));
  });
  expect(block.hasAttribute('data-selected')).toBe(false);

  fireEvent.click(screen.getByText(code));
  expect(block.hasAttribute('data-selected')).toBe(true);
});

test('there is nothing to copy before there is a site', () => {
  renderUi(<CodeBlock label="Code" code={null} />);
  expect(screen.getByText('The code shows up here once there is a site.').isConnected).toBe(true);
  expect(screen.getByRole('button', { name: 'Copy' }).hasAttribute('disabled')).toBe(true);
});

test.each<[CheckState, string]>([
  ['passed', 'In order'],
  ['running', 'Checking'],
  ['waiting', 'Waiting'],
  ['failed', 'Failed'],
  ['skipped', 'Not checked'],
])('a check that is %s says so', (state, words) => {
  renderUi(
    <CheckList label="Checks" isBusy={state === 'running'}>
      <CheckRow state={state} name="The site answers" note="In 0.4 seconds" />
    </CheckList>,
  );
  const row = screen.getByRole('listitem');
  expect(row.getAttribute('data-state')).toBe(state);
  expect(screen.getByRole('img', { name: words }).isConnected).toBe(true);
  expect(row.querySelector('[data-spinning]') !== null).toBe(state === 'running');
  expect(screen.getByRole('list').hasAttribute('aria-busy')).toBe(state === 'running');
});

test('a failed check says what to do', () => {
  renderUi(
    <CheckList label="Checks">
      <CheckRow
        state="failed"
        name="The code is missing"
        note="It is not on the page"
        action={<Button>Check again</Button>}
        help="Add it to every page."
      />
    </CheckList>,
  );
  expect(screen.getByRole('button', { name: 'Check again' }).isConnected).toBe(true);
  expect(screen.getByText('Add it to every page.').isConnected).toBe(true);
});

function Pages({ disabled = false }: { disabled?: boolean }) {
  const [texts, setTexts] = useState(['/careers']);
  return (
    <TextListField
      label="Pages"
      texts={texts}
      onChange={setTexts}
      disabled={disabled}
      note="Up to 20"
      describeText={(text) => `${text} and below`}
    />
  );
}

test('texts are added with Enter and removed one by one', () => {
  renderUi(<Pages />);
  const field = screen.getByLabelText('Pages', { selector: 'input' });
  field.focus();
  fireEvent.change(field, { target: { value: ' /app ' } });
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(screen.getByText('/app and below').isConnected).toBe(true);

  fireEvent.click(screen.getByRole('button', { name: 'Remove /careers and below' }));
  expect(screen.queryByText('/careers and below')).toBeNull();
});

test('a disabled list of texts can only be read', () => {
  renderUi(<Pages disabled />);
  expect(screen.getByText('/careers and below').isConnected).toBe(true);
  expect(screen.queryByRole('button')).toBeNull();
});
