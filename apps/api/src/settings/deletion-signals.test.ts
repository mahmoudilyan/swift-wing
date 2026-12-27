import { clerkPlugin } from '@clerk/fastify';
import { findRun, findWorkspaceName } from '@swift-wing/database';
import fastify from 'fastify';
import { afterAll, expect, test } from 'vitest';
import { openAreaServer } from '../../tests/open-area-server.ts';
import { clerk, createToken } from '../../tests/session-tokens.ts';
import { registerDeletionRoutes } from './register-deletion-routes.ts';

const { createEnrichedList, database, signalWithStart } = await openAreaServer();

test('wakes the runs of a deleted workspace so that they end at once', async () => {
  const list = await createEnrichedList();
  const { runId, workspaceId } = await list.startRun();
  const server = fastify();
  afterAll(() => server.close());
  await server.register(clerkPlugin, { ...clerk, hookName: 'onRequest' });
  registerDeletionRoutes(server, {
    billing: null,
    database,
    now: () => new Date(),
    requireWorkspace: () => Promise.resolve(workspaceId),
    signalWithStart,
  });
  signalWithStart.mockClear();

  const response = await server.inject({
    method: 'POST',
    url: '/workspace/delete',
    headers: { authorization: `Bearer ${createToken({ organizationId: 'org_example' })}` },
    payload: { name: await findWorkspaceName(database, workspaceId) },
  });

  expect(response.statusCode).toBe(204);
  expect((await findRun(database, { workspaceId, runId }))?.run.status).toBe('ending');
  expect(signalWithStart.mock.calls).toMatchObject([
    ['enrichmentRun', { workflowId: `enrichment-run-${runId}`, signal: 'runChanged' }],
  ]);
});
