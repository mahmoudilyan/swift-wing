import { Button } from '@mantine/core';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { SwiftwingProvider } from './swiftwing-provider.tsx';

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test('supplies the design system to Mantine components', () => {
  render(
    <SwiftwingProvider>
      <Button>Run enrichment</Button>
    </SwiftwingProvider>,
  );

  expect(screen.getByRole('button', { name: 'Run enrichment' }).isConnected).toBe(true);
});
