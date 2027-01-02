import { SwiftwingProvider } from '@swift-wing/ui';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, expect, test, vi } from 'vitest';
import { listReachSteps, reachNotes } from './describe-reach.ts';
import { ReachWithoutList } from './reach-without-list.tsx';

beforeAll(() => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});

afterEach(cleanup);

function BoxOf({ country }: { country: string | null }) {
  return (
    <SwiftwingProvider>
      <ReachWithoutList country={country} />
    </SwiftwingProvider>
  );
}

test('the steps open and close with one button, which keeps the focus', () => {
  render(<BoxOf country="SA" />);
  const box = screen.getByRole('region', { name: 'Reach them without a list' });
  expect(within(box).getByRole('heading', { level: 2 }).textContent).toBe(
    'Reach them without a list',
  );
  expect(box.textContent).toContain('for people in Saudi Arabia who run a business or a page');
  const button = within(box).getByRole('button', { name: 'Show the steps' });
  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(button.getAttribute('aria-controls')).toBeNull();
  expect(screen.queryByRole('list')).toBeNull();

  button.focus();
  fireEvent.click(button);
  expect(screen.getByRole('button', { name: 'Hide the steps' })).toBe(button);
  expect(document.activeElement).toBe(button);
  expect(button.getAttribute('aria-expanded')).toBe('true');
  const list = screen.getByRole('list', { name: 'Steps to make the ad' });
  expect(list.tagName).toBe('OL');
  expect(
    within(list)
      .getAllByRole('listitem')
      .map(({ textContent }) => textContent),
  ).toEqual(listReachSteps('SA'));
  const steps = document.getElementById(button.getAttribute('aria-controls') ?? '');
  expect(steps?.contains(list)).toBe(true);
  for (const note of reachNotes) {
    expect(steps?.textContent).toContain(note);
  }
  expect(within(box).queryByRole('link')).toBeNull();

  fireEvent.click(button);
  expect(screen.queryByRole('list')).toBeNull();
  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(button);
});

test('open steps stay open when another country has the most leads', () => {
  const { rerender } = render(<BoxOf country="SA" />);
  fireEvent.click(screen.getByRole('button', { name: 'Show the steps' }));
  rerender(<BoxOf country={null} />);
  expect(screen.getAllByRole('listitem').map(({ textContent }) => textContent)).toEqual(
    listReachSteps(null),
  );
});
