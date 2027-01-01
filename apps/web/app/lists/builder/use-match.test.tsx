import type { RuleGroup } from '@swift-wing/shared';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { MatchQuestion } from './ask-match.ts';
import { useMatch } from './use-match.ts';

const id = '0193b4c0-0000-7000-8000-000000000001';
const answer = vi.fn<(...request: Parameters<typeof fetch>) => Promise<Response>>();

function askFor(title: string, source: 'leads' | 'people' = 'people'): MatchQuestion {
  const rules: RuleGroup = {
    kind: 'group',
    id: 'top',
    match: 'all',
    rules: [{ kind: 'rule', id: 'a', field: 'job_title', operator: 'any_of', values: [title] }],
  };
  return source === 'leads'
    ? { source, rules }
    : { source, rules, leaveOutKnown: true, leaveOutDoNotContact: false };
}

function found(matchCount: number) {
  const count = { matchCount, companyCount: null, isExact: true };
  const value = { status: 'done', id, ...count, people: [], advice: null };
  return Response.json({ value });
}

function refuse(code: string, error: string, more: object = {}) {
  return Response.json({ error, code, ...more });
}

function wait(milliseconds: number) {
  return act(() => vi.advanceTimersByTimeAsync(milliseconds));
}

function show(question: MatchQuestion | null) {
  return renderHook((props: { question: MatchQuestion | null }) => useMatch(props.question), {
    initialProps: { question },
  });
}

function readCount({ result }: ReturnType<typeof show>) {
  const { state } = result.current;
  return 'match' in state ? [state.phase, state.match?.matchCount] : [state.phase];
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', answer);
  answer.mockImplementation(() => Promise.resolve(found(214)));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  answer.mockReset();
});

test('asks nothing without a complete rule', async () => {
  const hook = show(null);
  await wait(5000);

  expect(readCount(hook)).toEqual(['idle']);
  expect(answer).not.toHaveBeenCalled();
});

test('sends one search for five quick changes, 600 ms after the last', async () => {
  const hook = show(askFor('O'));
  for (const typed of ['Ow', 'Own', 'Owne', 'Owner']) {
    await wait(100);
    hook.rerender({ question: askFor(typed) });
  }
  await wait(599);
  expect(answer).not.toHaveBeenCalled();
  expect(readCount(hook)).toEqual(['counting', undefined]);

  await wait(1);
  expect(answer).toHaveBeenCalledTimes(1);
  expect(answer.mock.calls[0]?.[0]).toBe('/lists/new/preview?source=people');
  expect(answer.mock.calls[0]?.[1]?.body).toContain('"Owner"');
  expect(readCount(hook)).toEqual(['settled', 214]);
});

test('asks about leads after 300 ms', async () => {
  show(askFor('Owner', 'leads'));
  await wait(300);

  expect(answer.mock.calls[0]?.[0]).toBe('/lists/new/preview?source=leads');
});

test('never lets an older answer replace a newer one', async () => {
  const waiting: ((response: Response) => void)[] = [];
  answer.mockImplementation(() => new Promise((resolve) => waiting.push(resolve)));
  const hook = show(askFor('Older'));
  await wait(600);
  hook.rerender({ question: askFor('Newer') });
  await wait(600);

  waiting[1]?.(found(2));
  await wait(0);
  waiting[0]?.(found(1));
  await wait(0);

  expect(answer.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  expect(readCount(hook)).toEqual(['settled', 2]);
});

test('keeps the last count of the same source while it counts again', async () => {
  const hook = show(askFor('Owner'));
  await wait(600);
  hook.rerender({ question: askFor('Buyer') });
  expect(readCount(hook)).toEqual(['counting', 214]);

  hook.rerender({ question: askFor('Buyer', 'leads') });
  expect(readCount(hook)).toEqual(['counting', undefined]);
});

test('asks for the result until the count is done', async () => {
  answer
    .mockResolvedValueOnce(Response.json({ value: { status: 'counting', id } }))
    .mockResolvedValueOnce(Response.json({ value: { status: 'counting', id } }));
  const hook = show(askFor('Owner'));
  await wait(600);

  expect(answer.mock.calls.slice(1).map(([address]) => address)).toEqual(
    Array.from(
      { length: 2 },
      () => `/lists/new/preview?search=${id}&leaveOutKnown=true&leaveOutDoNotContact=false`,
    ),
  );
  expect(readCount(hook)).toEqual(['settled', 214]);
});

test('waits once when there were too many searches', async () => {
  answer.mockResolvedValueOnce(refuse('too_many_searches', 'Wait a moment.'));
  const hook = show(askFor('Owner'));
  await wait(600);
  expect(readCount(hook)).toEqual(['counting', undefined]);
  await wait(4999);
  expect(answer).toHaveBeenCalledTimes(1);

  await wait(1);
  expect(readCount(hook)).toEqual(['settled', 214]);

  answer.mockImplementation(() =>
    Promise.resolve(refuse('too_many_searches', 'That was a lot of changes at once.')),
  );
  hook.rerender({ question: askFor('Buyer') });
  await wait(20_000);
  expect(answer).toHaveBeenCalledTimes(4);
  expect(hook.result.current.state).toEqual({ phase: 'failed', message: null, ruleId: null });
});

test('says which rule was refused, and hides every other reason', async () => {
  answer.mockResolvedValueOnce(refuse('rule_refused', 'Choose another value.', { ruleId: 'a' }));
  const hook = show(askFor('Owner'));
  await wait(600);
  expect(hook.result.current.state).toEqual({
    phase: 'failed',
    message: 'Choose another value.',
    ruleId: 'a',
  });

  answer.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  hook.rerender({ question: askFor('Buyer') });
  await wait(600);
  expect(hook.result.current.state).toEqual({ phase: 'failed', message: null, ruleId: null });

  act(() => {
    hook.result.current.askAgain();
  });
  await wait(600);
  expect(readCount(hook)).toEqual(['settled', 214]);
});

test('says that too many tools were asked about today', async () => {
  const message = 'This workspace asked about many different tools today.';
  answer.mockResolvedValueOnce(refuse('too_many_tools', message));
  const hook = show(askFor('Owner'));
  await wait(600);

  expect(hook.result.current.state).toEqual({ phase: 'failed', message, ruleId: null });
});
