import { SwiftwingProvider } from '@swift-wing/ui';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { MessageNotice } from './message-notice.tsx';

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn(() => Promise.resolve()) } });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test.each([
  ['plain', 'status'],
  ['failed', 'alert'],
] as const)(
  'a %s message is read out without its buttons, also after copying',
  async (tone, role) => {
    const copy = { words: 'Copy the text', text: 'Please delete' };
    render(
      <MessageNotice
        message={{ title: 'Ada will not be contacted', text: 'Within a day.', tone, copy }}
        onDismiss={vi.fn()}
      />,
      { wrapper: SwiftwingProvider },
    );
    const spoken = screen.getAllByRole(role).find(({ textContent }) => textContent !== '');
    expect(spoken?.textContent).toBe('Ada will not be contactedWithin a day.');

    fireEvent.click(screen.getByRole('button', { name: 'Copy the text' }));

    expect(await screen.findByText('Copied.')).toBeDefined();
    expect(spoken?.textContent).toBe('Ada will not be contactedWithin a day.');
    expect(spoken?.contains(screen.getByText('Copied.'))).toBe(false);
  },
);

test('a message about a deleted date offers do not contact next to its words', () => {
  const onBlock = vi.fn();
  render(
    <MessageNotice
      message={{ title: 'The date is gone from this list only.', tone: 'plain' }}
      onBlock={onBlock}
      onDismiss={vi.fn()}
    />,
    { wrapper: SwiftwingProvider },
  );

  fireEvent.click(screen.getByRole('button', { name: "Don't contact" }));

  expect(onBlock).toHaveBeenCalledOnce();
  expect(screen.getByRole('status').textContent).toBe('The date is gone from this list only.');
});
