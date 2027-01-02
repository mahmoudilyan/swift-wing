import { randomUUID } from 'node:crypto';
import {
  addAudienceMember,
  createLeadList,
  deleteList,
  findAudience,
  indexLeadChanges,
} from '@swift-wing/database';
import { openAudiences } from './open-audiences.ts';
import type { AudienceLead } from './open-audiences.ts';

export const minute = 60_000;
export const day = 24 * 60 * minute;
export const at = (name: string) => `${name}@shop.example`;
export const mail = (name: string) => ({ work_email: at(name) });

export async function openRestingAudiences() {
  const audiences = await openAudiences();
  const { access, clock, createSynced, database, fake, job, query, signalWithStart, sync } =
    audiences;

  type Audience = Awaited<ReturnType<typeof createSynced>>;
  type Options = Parameters<typeof sync>[1];

  const pausing = ({ audienceId }: Pick<Audience, 'audienceId'>) =>
    query('update audiences set paused_at = now() where id = $1', [audienceId]);
  const deletingList = ({ sheetId, workspaceId }: Pick<Audience, 'sheetId' | 'workspaceId'>) =>
    deleteList(database, { workspaceId, sheetId });

  async function createFinished(
    leads: readonly AudienceLead[],
    options: Partial<Parameters<typeof createSynced>[0]> = {},
  ) {
    const audience = await createSynced({ platform: 'meta', ...options, leads });
    await sync(audience.targetId);
    return audience;
  }

  function countSignals({ targetId }: Audience) {
    const calls: unknown[][] = signalWithStart.mock.calls;
    return calls.filter(([, options]) => JSON.stringify(options).includes(targetId)).length;
  }

  async function askJob(audience: Audience) {
    fake.requests.length = 0;
    signalWithStart.mockClear();
    await job('syncAudiences');
    return countSignals(audience);
  }

  async function passDays(audience: Audience, days = 1, options?: Options) {
    clock.aheadMs += days * day;
    const signals = await askJob(audience);
    return signals === 0 ? undefined : sync(audience.targetId, options);
  }

  function setLastCheck({ targetId }: Audience, ago: number) {
    clock.aheadMs = 0;
    return query('update audience_targets set list_read_at = $2 where id = $1', [
      targetId,
      new Date(Date.now() - ago),
    ]);
  }

  function listSends() {
    return fake.requests
      .filter(({ path }) => /users|audienceMembers/.test(path))
      .map(({ body, method, path }) => {
        const isRemoval =
          method === 'DELETE' || path.includes(':remove') || body.includes('REMOVE');
        return { body, kind: isRemoval ? 'remove' : 'add' };
      });
  }

  async function addByWorkflow(audience: Audience, lead: AudienceLead) {
    const { audienceId, platform, workspaceId } = audience;
    const other = await createSynced({ leads: [lead], platform, workspaceId });
    for (const rowId of await other.leads.rowIds()) {
      await database.transaction((transaction) =>
        addAudienceMember(transaction, {
          ...{ workspaceId, audienceId, rowId },
          workflowId: randomUUID(),
        }),
      );
    }
  }

  async function readTarget({ audienceId, workspaceId }: Audience) {
    const { platformsSetUp } = access;
    const request = { workspaceId, audienceId, platformsSetUp, at: access.now() };
    const shown = await findAudience(database, request);
    return shown?.targets[0];
  }

  function signOut({ connectionId }: Audience) {
    return query(
      `update connections set status = 'signed_out', signed_out_at = now(), access_token = null,
         refresh_token = null where id = $1`,
      [connectionId],
    );
  }

  async function indexAll() {
    while ((await indexLeadChanges(database)).hasMore) {
      await Promise.resolve();
    }
  }

  async function followSavedSearch(
    audience: Audience,
    { country, isLive }: { country: string; isLive: boolean },
  ) {
    const { audienceId, workspaceId } = audience;
    await indexAll();
    const saved = await createLeadList(database, {
      ...{ workspaceId, requestId: randomUUID(), name: `Saved ${randomUUID()}`, isLive },
      rules: {
        ...({ kind: 'group', id: 'all', match: 'all' } as const),
        rules: [
          { kind: 'rule', id: 'one', field: 'country', operator: 'any_of', values: [country] },
        ],
      },
    });
    if (saved.status !== 'created') {
      throw new Error(saved.status);
    }
    await indexAll();
    await query('update audiences set sheet_id = $2 where id = $1', [audienceId, saved.listId]);
    await audience.request();
    await sync(audience.targetId);
    return { workspaceId, sheetId: saved.listId };
  }

  return {
    ...audiences,
    addByWorkflow,
    askJob,
    createFinished,
    deletingList,
    followSavedSearch,
    indexAll,
    listKinds: () => listSends().map(({ kind }) => kind),
    listSends,
    passDays,
    pausing,
    readTarget,
    resting: [
      ['a paused audience', pausing],
      ['a deleted list', deletingList],
    ] as const,
    setLastCheck,
    signOut,
  };
}

export type RestingAudience = Awaited<
  ReturnType<Awaited<ReturnType<typeof openRestingAudiences>>['createFinished']>
>;
