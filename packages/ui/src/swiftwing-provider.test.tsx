import { screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { renderUi } from '../tests/render-ui.tsx';
import { Button } from './button.tsx';

afterEach(() => {
  localStorage.clear();
});

test('supplies the design system to components', () => {
  renderUi(<Button>Run enrichment</Button>);

  expect(screen.getByRole('button', { name: 'Run enrichment' }).isConnected).toBe(true);
});

test('stays light when a dark choice was saved', () => {
  localStorage.setItem('mantine-color-scheme-value', 'dark');

  renderUi(<Button>Run enrichment</Button>);

  expect(document.documentElement.getAttribute('data-mantine-color-scheme')).toBe('light');
});
