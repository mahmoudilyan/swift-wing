import { createServer } from 'node:http';
import { afterAll, expect, test } from 'vitest';
import { createToolSources } from './tool-sources.ts';

const server = createServer(({ url = '' }, response) => {
  response.writeHead(url.endsWith('GTM-GONE1') ? 404 : 200).end(`tags of ${url}`);
});
await new Promise<void>((resolve) => {
  server.listen(0, '127.0.0.1', resolve);
});
const address = server.address();
const port = typeof address === 'object' ? (address?.port ?? 0) : 0;

afterAll(() => {
  server.closeAllConnections();
  server.close();
});

const sources = createToolSources({
  userAgent: 'SwiftwingBot/1.0',
  allowsPrivate: true,
  tagsAddress: `http://127.0.0.1:${String(port)}`,
  nameServers: ['127.0.0.1:1'],
  timeoutMs: 500,
});

test('reads a public tag container', async () => {
  expect(await sources.readTags('GTM-ABCD1')).toBe('tags of /gtm.js?id=GTM-ABCD1');
});

test('reads nothing from a container that is gone', async () => {
  expect(await sources.readTags('GTM-GONE1')).toBe('');
});

test('goes on without records when no name server answers', async () => {
  expect(await sources.readRecords('shop.example')).toEqual({ mail: [], texts: [] });
});
