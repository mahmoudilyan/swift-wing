import { SwiftwingProvider } from '@swift-wing/ui';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRoutesStub, data, Link, Outlet } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { LoadingLine } from './loading-line.tsx';
import { PageError } from './page-error.tsx';

const load = vi.fn<() => unknown>();

const App = createRoutesStub([
  {
    Component: () => (
      <>
        <Link to="/ads">Ads</Link>
        <LoadingLine />
        <Outlet />
      </>
    ),
    children: [
      {
        ErrorBoundary: ({ error }: { error: unknown }) => <PageError error={error} />,
        children: [
          { path: '/', Component: () => <h1>Start</h1> },
          { path: '/ads', loader: load, Component: () => <h1>Your ads</h1> },
        ],
      },
    ],
  },
]);

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  render(<App />, { wrapper: SwiftwingProvider });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  load.mockReset();
});

function fail(status: number) {
  return () => {
    throw data({ error: 'No' }, { status });
  };
}

test('keeps the navigation and loads the data again on request', async () => {
  load.mockImplementationOnce(fail(500)).mockReturnValue(null);
  fireEvent.click(screen.getByRole('link', { name: 'Ads' }));

  await screen.findByRole('heading', { level: 1, name: 'Something went wrong' });
  expect(screen.getByRole('link', { name: 'Ads' })).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await screen.findByRole('heading', { level: 1, name: 'Your ads' });
});

test('offers the lists when a page does not exist', async () => {
  load.mockImplementation(fail(404));
  fireEvent.click(screen.getByRole('link', { name: 'Ads' }));

  await screen.findByRole('heading', { level: 1, name: 'Page not found' });
  expect(screen.getByRole('link', { name: 'Go to your lists' }).getAttribute('href')).toBe(
    '/lists',
  );
});

test('says that a page is loading until it is there', async () => {
  const page = Promise.withResolvers<null>();
  load.mockReturnValue(page.promise);
  expect(screen.queryByRole('progressbar')).toBeNull();
  fireEvent.click(screen.getByRole('link', { name: 'Ads' }));

  await screen.findByRole('progressbar', { name: 'Loading page' });
  expect(screen.getByRole('heading', { name: 'Start' })).toBeDefined();
  page.resolve(null);
  await screen.findByRole('heading', { name: 'Your ads' });
  expect(screen.queryByRole('progressbar')).toBeNull();
});
