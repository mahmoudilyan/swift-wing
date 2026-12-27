import { screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import { readText, renderUi } from '../tests/render-ui.tsx';
import { Attempt } from './attempt.tsx';
import { Brand } from './brand.tsx';
import { EmptyState } from './empty-state.tsx';
import { FactList, FactRow } from './fact-list.tsx';
import { Icon } from './icon.tsx';
import { Logo } from './logo.tsx';
import { Meter } from './meter.tsx';
import { Notice } from './notice.tsx';
import { StatusBadge } from './status-badge.tsx';
import { Text } from './text.tsx';

function readMeter(share: number) {
  const { container, unmount } = renderUi(<Meter share={share} />);
  const fill = container.querySelector<HTMLElement>('[aria-hidden="true"] > div');
  const shown = { width: fill?.style.width, isStarted: fill?.hasAttribute('data-started') };
  unmount();
  return shown;
}

test('a meter stays between empty and full', () => {
  expect(readMeter(0.43)).toEqual({ width: '43%', isStarted: true });
  expect(readMeter(-1)).toEqual({ width: '0%', isStarted: false });
  expect(readMeter(7)).toEqual({ width: '100%', isStarted: true });
  expect(readMeter(0.0001).isStarted).toBe(true);
  expect(readMeter(Number.NaN)).toEqual({ width: '0%', isStarted: false });
});

test('icons and logos are silent unless named', () => {
  const { container } = renderUi(
    <>
      <Icon name="check" />
      <Logo name="linkedin" />
      <Icon name="failed" label="Failed" />
      <Logo name="meta" label="Meta" />
    </>,
  );

  expect(container.querySelectorAll('svg[aria-hidden="true"]')).toHaveLength(2);
  expect(screen.getAllByRole('img').map((image) => image.getAttribute('aria-label'))).toEqual([
    'Failed',
    'Meta',
  ]);
});

test('a status always has words', () => {
  renderUi(
    <>
      <StatusBadge status="capped" />
      <StatusBadge status="running">Running, 13 of 120</StatusBadge>
    </>,
  );

  expect(screen.getByText('Stopped at cap').isConnected).toBe(true);
  expect(screen.getByText('Running, 13 of 120').isConnected).toBe(true);
});

test('a notice is announced only when asked to', () => {
  const { rerender } = renderUi(<Notice title="Meta signed you out">Sign in again.</Notice>);
  expect(screen.queryByRole('alert')).toBe(null);

  rerender(
    <Notice title="Meta signed you out" isAnnounced>
      Sign in again.
    </Notice>,
  );

  expect(screen.getByRole('alert').textContent).toBe('Meta signed you outSign in again.');
});

test('an empty state is a heading of the level the page needs', () => {
  const { rerender } = renderUi(<EmptyState title="No lists yet">Make one.</EmptyState>);
  expect(screen.getByRole('heading', { level: 2, name: 'No lists yet' }).isConnected).toBe(true);

  rerender(
    <EmptyState title="Page not found" level={1}>
      It belongs to another workspace.
    </EmptyState>,
  );

  expect(screen.getByRole('heading', { level: 1 }).getAttribute('tabindex')).toBe('-1');
});

test('facts pair each name with its value', () => {
  renderUi(
    <FactList>
      <FactRow name="Company domain">ospreytile.co</FactRow>
      <FactRow name="Total" isTotal>
        9 credits
      </FactRow>
    </FactList>,
  );

  expect(screen.getAllByRole('term').map((name) => name.textContent)).toEqual([
    'Company domain',
    'Total',
  ]);
  expect(screen.getAllByRole('definition').map((value) => value.textContent)).toEqual([
    'ospreytile.co',
    '9 credits',
  ]);
});

test('text uses the element it is given', () => {
  renderUi(
    <Text look="section-title" as="h2" id="title">
      How it works
    </Text>,
  );

  expect(screen.getByRole('heading', { level: 2, name: 'How it works' }).id).toBe('title');
});

test('the brand and attempts can be read aloud', () => {
  renderUi(
    <>
      <Brand look="ink" />
      <Attempt result="missed" />
      <Attempt result="skipped" />
    </>,
  );

  expect(readText()).toBe('SwiftwingNo matchNot asked');
});
