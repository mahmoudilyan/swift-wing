import { SwiftwingProvider } from '@swift-wing/ui';
import { cleanup, render, screen } from '@testing-library/react';
import { createRoutesStub } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ErrorPage } from './error-page.tsx';

const missing = { status: 404, statusText: '', internal: true, data: null };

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

function show(error: unknown) {
  const App = createRoutesStub([
    { path: '/signals', Component: () => <ErrorPage error={error} /> },
  ]);
  render(<App initialEntries={['/signals?q=riyadh']} />, { wrapper: SwiftwingProvider });
}

test('a page that could not load can be asked for again', () => {
  show(new Error('No answer'));
  expect(screen.getByRole('link', { name: 'Try again' }).getAttribute('href')).toBe(
    '/signals?q=riyadh',
  );
  expect(screen.getByRole('link', { name: 'Go to the home page' })).toBeDefined();
});

test('a page that does not exist is not asked for again', () => {
  show(missing);
  expect(screen.getByRole('heading', { name: 'Page not found' })).toBeDefined();
  expect(screen.queryByRole('link', { name: 'Try again' })).toBeNull();
});
