import { afterEach, expect, test } from 'vitest';
import { buildServer } from './build-server.ts';

const server = buildServer();

afterEach(async () => {
  await server.close();
});

test('reports that it is healthy', async () => {
  const response = await server.inject({ method: 'GET', url: '/health' });

  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({ status: 'ok' });
});
