import type { WorkspaceSummary } from '@swift-wing/shared';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { reloadPage } from '../reload-page.ts';
import { CreditsLeft } from './credits-left.tsx';
import { WorkspaceSummaryProvider } from './workspace-summary.tsx';

vi.mock('../reload-page.ts', () => ({ reloadPage: vi.fn() }));

const loaded: WorkspaceSummary = {
  id: '0193b4c0-0000-7000-8000-000000000001',
  name: 'Kestrel Robotics',
  plan: null,
  credits: {
    monthly: 10_000,
    total: 10_000,
    left: 4347,
    used: 5653,
    next: 10_000,
    renewsOn: '2027-01-01',
  },
  hasActiveRun: false,
  canBuyCredits: false,
  buyingBlock: 'not_set_up',
  accountProblem: null,
};
const later = { ...loaded, credits: { ...loaded.credits, left: 4300, used: 5700 } };
const answer = vi.fn<(...request: Parameters<typeof fetch>) => Promise<Response>>();

function show(summary: WorkspaceSummary) {
  return (
    <WorkspaceSummaryProvider loaded={summary}>
      <CreditsLeft />
    </WorkspaceSummaryProvider>
  );
}

function setVisibility(visibilityState: 'hidden' | 'visible') {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    value: visibilityState,
  });
  document.dispatchEvent(new Event('visibilitychange'));
}

function wait(milliseconds: number) {
  return act(() => vi.advanceTimersByTimeAsync(milliseconds));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', answer);
  answer.mockImplementation(() => Promise.resolve(Response.json(later)));
  setVisibility('visible');
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

test('draws what is left of the total', () => {
  const { container } = render(show(loaded));

  expect(container.textContent).toBe('4,347 credits left');
  expect(container.querySelector('[style]')?.getAttribute('style')).toBe('width: 43.47%;');
});

test('asks again after a minute, and after 5 seconds during a run', async () => {
  const { rerender } = render(show(loaded));
  await wait(59_000);
  expect(answer).not.toHaveBeenCalled();
  await wait(1000);
  expect(screen.getByText('4,300 credits left')).toBeDefined();

  rerender(show({ ...loaded, hasActiveRun: true }));
  expect(screen.getByText('4,347 credits left')).toBeDefined();
  await wait(5000);
  expect(answer).toHaveBeenCalledTimes(2);
  expect(screen.getByText('4,300 credits left')).toBeDefined();
});

test('asks nothing while hidden, and once on return', async () => {
  render(show({ ...loaded, hasActiveRun: true }));
  setVisibility('hidden');
  await wait(60_000);
  expect(answer).not.toHaveBeenCalled();

  setVisibility('visible');
  await wait(0);
  expect(answer).toHaveBeenCalledTimes(1);
});

test.each([
  ['cannot be sent', () => Promise.reject(new TypeError('Failed to fetch'))],
  ['fails', () => Promise.resolve(Response.json({ error: 'Down' }, { status: 500 }))],
  ['ends on a page', () => Promise.resolve(new Response('<!doctype html>'))],
])('keeps the last number when the request %s', async (_name, respond) => {
  answer.mockImplementation(respond);
  render(show(loaded));
  await wait(60_000);

  expect(answer).toHaveBeenCalledTimes(1);
  expect(screen.getByText('4,347 credits left')).toBeDefined();
});

test('forgets an answer that a newer page load has overtaken', async () => {
  const late = Promise.withResolvers<Response>();
  answer.mockReturnValue(late.promise);
  const { rerender } = render(show(loaded));
  await wait(60_000);
  rerender(show({ ...loaded, credits: { ...loaded.credits, left: 4000 } }));
  late.resolve(Response.json(later));
  await wait(0);

  expect(screen.getByText('4,000 credits left')).toBeDefined();
});

test('reloads the page after another tab switched the workspace', async () => {
  answer.mockImplementation(() =>
    Promise.resolve(Response.json({ ...later, id: '0193b4c0-0000-7000-8000-000000000002' })),
  );
  render(show(loaded));
  await wait(60_000);

  expect(reloadPage).toHaveBeenCalledTimes(1);
});
