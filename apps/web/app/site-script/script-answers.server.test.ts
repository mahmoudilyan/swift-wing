import { beforeEach, expect, test, vi } from 'vitest';
import { createScriptAnswers } from './create-script-answers.server.ts';
import { readLimitedBytes } from './read-limited-bytes.server.ts';

const publicKey = `sw_${'a1'.repeat(12)}`;
const place = { appUrl: 'https://app.example', publicKey };
const settings = { consent: 'always', readsForms: false, quietPaths: ['/</script>'] };
const loadSettings = vi.fn<(key: string) => Promise<Response>>();
const world = { now: 0 };

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  loadSettings.mockReset().mockImplementation(() => Promise.resolve(Response.json(settings)));
});

function open() {
  const answer = createScriptAnswers({
    code: 'run(siteScriptOptions)',
    loadSettings,
    now: () => world.now,
  });
  return (headers: Record<string, string> = {}, change: Partial<typeof place> = {}) =>
    answer(new Request('https://app.example/signals.js', { headers }), { ...place, ...change });
}

test('answers the script with the settings of the site', async () => {
  const answer = await open()();
  expect(answer.status).toBe(200);
  expect(Object.fromEntries(answer.headers)).toMatchObject({
    'cache-control': 'public, max-age=300',
    'content-type': 'text/javascript; charset=utf-8',
    'cross-origin-resource-policy': 'cross-origin',
  });
  const text = await answer.text();
  expect(text).not.toContain('</script');
  const run = `(function(siteScriptOptions){run(siteScriptOptions)})(`;
  expect(text.startsWith(run)).toBe(true);
  expect(JSON.parse(text.slice(run.length, -3))).toEqual({
    ...settings,
    publicKey,
    collectUrl: 'https://app.example/collect',
  });
});

test('says when nothing changed', async () => {
  const ask = open();
  const etag = (await ask()).headers.get('etag') ?? '';
  const answer = await ask({ 'if-none-match': `W/${etag}` });
  expect([answer.status, await answer.text()]).toEqual([304, '']);
  loadSettings.mockResolvedValueOnce(Response.json({ ...settings, readsForms: true }));
  world.now += 60_000;
  expect((await ask({ 'if-none-match': etag })).status).toBe(200);
});

test('asks the API once a minute, and keeps the last answer while it is away', async () => {
  const ask = open();
  await ask();
  await ask();
  expect(loadSettings).toHaveBeenCalledTimes(1);
  world.now += 60_000;
  loadSettings.mockRejectedValue(new Error('away'));
  expect((await ask()).status).toBe(200);
});

test('an unknown key is an answer, and an unreachable API is not remembered', async () => {
  const ask = open();
  expect((await ask({}, { publicKey: '../sites' })).status).toBe(404);
  expect(loadSettings).not.toHaveBeenCalled();
  loadSettings.mockResolvedValueOnce(new Response(null, { status: 404 }));
  expect((await ask()).status).toBe(404);

  const other = open();
  loadSettings.mockResolvedValueOnce(new Response(null, { status: 500 }));
  const failed = await other();
  expect([failed.status, failed.headers.get('cache-control')]).toEqual([503, 'no-store']);
  expect((await other()).status).toBe(200);
});

test('reads a body only up to its limit', async () => {
  const write = (body: BodyInit | null, headers = {}) =>
    new Request('https://app.example/collect', { method: 'POST', body, headers });
  const stream = (size: number) =>
    new Request('https://app.example/collect', {
      method: 'POST',
      body: new Blob(['x'.repeat(size)]).stream(),
      ...{ duplex: 'half' },
    });
  expect(await readLimitedBytes(write('سلة'), 10)).toEqual(Buffer.from('سلة'));
  expect(await readLimitedBytes(write('a', { 'content-length': '11' }), 10)).toBeUndefined();
  expect(await readLimitedBytes(write(null), 10)).toBeUndefined();
  expect(await readLimitedBytes(stream(10), 10)).toEqual(Buffer.from('x'.repeat(10)));
  expect(await readLimitedBytes(stream(11), 10)).toBeUndefined();
});
