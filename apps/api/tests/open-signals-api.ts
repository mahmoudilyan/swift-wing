import { randomUUID } from 'node:crypto';
import { createSite } from '@swift-wing/database';
import { trackedSignalsSchema } from '@swift-wing/shared';
import { describeSignal } from './describe-signal.ts';
import { openWorkflowsApi } from './open-workflows-api.ts';

export async function openSignalsApi() {
  const api = await openWorkflowsApi();

  async function openWorkspace() {
    const workspace = await api.openWorkspace();
    const { createList, send, workspaceId } = workspace;
    const { sheetId: listId } = await createList(['Ada']);
    const site = await createSite(api.database, {
      ...{ workspaceId, userId: 'user_1', domain: 'shop.example', consent: 'always' },
    });
    const siteId = 'siteId' in site ? site.siteId : '';
    const describe = (change: object = {}) => ({
      ...describeSignal({ listId, siteId }),
      ...{ actions: [], ...change },
    });
    return {
      ...{ ...workspace, listId, siteId },
      describe,
      create: (change?: object) =>
        send('POST', '/signals', { requestId: randomUUID(), ...describe(change) }),
      readTracked: async () =>
        trackedSignalsSchema.parse((await send('GET', '/signals/tracked')).body),
    };
  }

  return { ...api, openWorkspace };
}
