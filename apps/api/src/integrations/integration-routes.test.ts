import { randomUUID } from 'node:crypto';
import { integrationsSchema } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { describeWorkflow, openWorkflowsApi } from '../../tests/open-workflows-api.ts';

const api = await openWorkflowsApi();

test('tells what uses the integrations of this workspace only', async () => {
  const mine = await api.openWorkspace();
  const stranger = await api.openWorkspace();
  const { sheetId } = await mine.createList(['Ada']);
  const { id } = await mine.create(
    describeWorkflow({ type: 'lead_joins_list', sheetId }, [
      { id: randomUUID(), type: 'call_webhook', url: 'https://hooks.example.com/in' },
    ]),
  );
  const { body, status } = await mine.send('GET', '/integrations');
  expect(status).toBe(200);
  expect(integrationsSchema.parse(body)).toEqual({
    isAdmin: true,
    sites: [],
    uses: [{ integration: 'webhook', kind: 'workflow', id, name: 'Welcome' }],
    activity: [],
    webhook: { setUp: true, addressCount: 1 },
  });
  expect((await stranger.send('GET', '/integrations')).body).toEqual({
    isAdmin: true,
    sites: [],
    uses: [],
    activity: [],
    webhook: { setUp: true, addressCount: 0 },
  });
});
