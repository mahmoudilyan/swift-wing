import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { createRoutesStub, redirect, useLocation } from 'react-router';
import { afterEach, expect, test } from 'vitest';
import { useTakenParameters } from './use-taken-parameters.ts';

const names = ['removed'] as const;

afterEach(cleanup);

function Page() {
  const { removed } = useTakenParameters(names);
  const { search } = useLocation();
  return <p>{`${removed ?? 'nothing'} removed at ${search}`}</p>;
}

test('keeps the message and loads nothing again when it cleans the address', async () => {
  let loads = 0;
  const loader = () => {
    loads += 1;
    return loads === 1 ? null : redirect('/other');
  };
  const Stub = createRoutesStub([
    { path: '/websites', Component: Page, HydrateFallback: () => null, loader },
    { path: '/other', Component: () => <p>Another page</p> },
  ]);
  render(<Stub initialEntries={['/websites?removed=shop.example&site=1']} />);

  expect(await screen.findByText('shop.example removed at ?site=1')).toBeDefined();
  await waitFor(() => {
    expect(screen.queryByText('Another page')).toBeNull();
  });
  expect(loads).toBe(1);
});
