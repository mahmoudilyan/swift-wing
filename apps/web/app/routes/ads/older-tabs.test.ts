import { RouterContextProvider } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { loadFromApi, submitToApi } from '../../call-api.server.ts';
import { loader } from './audience.tsx';
import { action } from './estimate.ts';

vi.mock('../../call-api.server.ts', () => ({
  loadFromApi: vi.fn(),
  submitToApi: vi.fn(),
  writeJson: vi.fn(),
}));

afterEach(() => {
  vi.resetAllMocks();
});

const audienceId = '0193b4c0-0000-7000-8000-000000000001';

function open<Pattern extends string>(pattern: Pattern, init?: RequestInit) {
  const url = new URL(`http://127.0.0.1${pattern}`);
  const request = new Request(url, init);
  return { context: new RouterContextProvider(), pattern, request, url };
}

test('a tab from before this version still finds the offers to find emails, all empty', async () => {
  vi.mocked(submitToApi).mockResolvedValue({ value: { leadCount: 1 } });
  const body = JSON.stringify({
    ...{ listId: audienceId, platforms: [] },
    match: { name: true, email: true, phone: true },
  });
  const counted = await action({
    ...open('/ads/estimate', { method: 'POST', body }),
    params: {},
  });
  expect(counted).toEqual({ value: { leadCount: 1, findEmails: null } });

  vi.mocked(loadFromApi).mockResolvedValue({ platforms: [], targets: [] });
  const page = await loader({ ...open('/ads/:audienceId'), params: { audienceId } });
  expect(page.data.audience).toMatchObject({ targets: [], withoutEmailCount: 0 });
});
