import { once } from 'node:events';
import { createServer } from 'node:http';
import { afterEach, expect, onTestFinished, test, vi } from 'vitest';

async function openReady(apiUrl: string) {
  vi.resetModules();
  vi.stubEnv('API_URL', apiUrl);
  const { loader } = await import('./routes/ready.ts');
  const answer = await loader();
  const body: unknown = await answer.json();
  return { status: answer.status, body };
}

async function startApi(status: number) {
  const api = createServer((request, response) => {
    response
      .writeHead(request.url === '/ready' ? status : 404, { 'x-inside': 'postgres' })
      .end('Private details');
  });
  api.listen(0, '127.0.0.1');
  await once(api, 'listening');
  onTestFinished(() => void api.close());
  const address = api.address();
  return `http://127.0.0.1:${String(typeof address === 'object' ? address?.port : undefined)}`;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

test('is ready when the API is', async () => {
  expect(await openReady(await startApi(200))).toEqual({ status: 200, body: { status: 'ok' } });
});

test('passes on nothing but the state when the API is not ready or away', async () => {
  vi.spyOn(console, 'error').mockReturnValue();
  const unavailable = { status: 503, body: { status: 'unavailable' } };

  expect(await openReady(await startApi(503))).toEqual(unavailable);
  expect(await openReady('http://127.0.0.1:1')).toEqual(unavailable);
});

test('says that the web app itself runs without asking the API', async () => {
  const { loader } = await import('./routes/health.ts');

  expect(await loader().json()).toEqual({ status: 'ok' });
});
