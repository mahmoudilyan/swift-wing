import { randomUUID } from 'node:crypto';
import {
  addLeadsToDoNotContact,
  cancelListBuild,
  createEmptyList,
  createLeadList,
  deleteList,
  findBuilderFacts,
  findList,
  findListProgress,
  findListUses,
  findUsage,
  listLists,
  renameList,
  startListBuild,
} from '@swift-wing/database';
import type { NewListBuild } from '@swift-wing/database';
import {
  addCompaniesSchema,
  addPeopleSchema,
  createEmptyListSchema,
  createListSchema,
  defaultStoreSeconds,
  doNotContactRequestSchema,
  listQuerySchema,
  nameSchema,
  roundCreditsDown,
} from '@swift-wing/shared';
import type {
  AddCompanies,
  AddPeople,
  CreateList,
  ListBuilder,
  ListPage,
  ListUses,
} from '@swift-wing/shared';
import { runListBuild, signalLeadIndex, signalRun } from '@swift-wing/workflows/client';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { BackgroundWork } from '../connect-to-temporal.ts';
import { HttpError } from '../http-error.ts';
import type { WorkspaceRouteOptions } from '../require-workspace.ts';
import { arrangeLists, describeList } from './arrange-lists.ts';
import { requireCompanySource, requirePeopleSource } from './data-sources.ts';
import { describeRefusal, readListId, requireList } from './refusals.ts';

export type ListRouteOptions = WorkspaceRouteOptions &
  Pick<BackgroundWork, 'signalWithStart'> & { storeSeconds?: number | undefined };

const parametersSchema = z.object({ listId: z.unknown() });
const intoSchema = z.object({ into: z.unknown().optional() });
const newListSchema = z.union([createListSchema, createEmptyListSchema]);
const renameSchema = z.object({ name: nameSchema });

function createListActions({ database, signalWithStart }: ListRouteOptions) {
  async function startBuild(build: NewListBuild) {
    const result = await startListBuild(database, build);
    if (result.status !== 'started') {
      throw describeRefusal(result, 'query' in build ? 'companies' : 'people');
    }
    await runListBuild(signalWithStart, result.buildId);
    return result.listId;
  }

  async function addPeople(
    workspaceId: string,
    destination: NewListBuild['destination'],
    { companyLimit, requestId, rules, leaveOutKnown, leaveOutDoNotContact, peopleCount }: AddPeople,
  ) {
    const { kind } = await requirePeopleSource(database, rules);
    if (kind === 'through_companies' && companyLimit === null) {
      throw new HttpError(400, 'Enter how many companies to look in.');
    }
    const leaveOut = { leaveOutKnown, leaveOutDoNotContact };
    const order = { workspaceId, requestId, destination, at: new Date(), ...leaveOut };
    return startBuild({
      ...{ ...order, rules, peopleCount },
      companyLimit: kind === 'through_companies' ? companyLimit : null,
    });
  }

  async function addCompanies(
    workspaceId: string,
    destination: NewListBuild['destination'],
    { requestId, query, leaveOutKnown, leaveOutDoNotContact, companyCount }: AddCompanies,
  ) {
    await requireCompanySource(database);
    const leaveOut = { leaveOutKnown, leaveOutDoNotContact };
    const order = { workspaceId, requestId, destination, at: new Date(), ...leaveOut };
    return startBuild({ ...order, query, companyCount });
  }

  async function addLeads(
    workspaceId: string,
    { requestId, name, rules, isLive }: Extract<CreateList, { source: 'leads' }>,
  ) {
    const list = { workspaceId, requestId, name, rules, isLive };
    const result = await createLeadList(database, list);
    if (result.status !== 'created') {
      throw describeRefusal(result);
    }
    await signalLeadIndex(signalWithStart);
    return result.listId;
  }

  async function addNothing(
    workspaceId: string,
    { requestId = randomUUID(), name }: z.output<typeof createEmptyListSchema>,
  ) {
    const result = await createEmptyList(database, { workspaceId, requestId, name });
    if (result.status !== 'created') {
      throw describeRefusal(result);
    }
    return result.listId;
  }

  return {
    addCompanies,
    addPeople,
    create(workspaceId: string, list: z.output<typeof newListSchema>) {
      switch (list.source) {
        case 'people_search':
          return addPeople(workspaceId, { name: list.name }, list);
        case 'leads':
          return addLeads(workspaceId, list);
        case 'technology':
          return addCompanies(workspaceId, { name: list.name }, list);
        case undefined:
          return addNothing(workspaceId, list);
      }
    },
  };
}

function registerReadingRoutes(
  server: FastifyInstance,
  { database, requireWorkspace, storeSeconds = defaultStoreSeconds }: ListRouteOptions,
) {
  server.get('/lists', async (request): Promise<ListPage> => {
    const query = listQuerySchema.parse(request.query);
    const workspaceId = await requireWorkspace(request);
    const [lists, usage] = await Promise.all([
      listLists(database, workspaceId),
      findUsage(database, { workspaceId, at: new Date() }),
    ]);
    const { shown, ...counts } = arrangeLists(lists, query);
    const progress = await findListProgress(
      database,
      shown.map(({ id }) => id),
    );
    return {
      ...counts,
      creditsUsedMicros: usage?.spentMicros ?? 0,
      lists: shown.map((list) => describeList(list, progress.get(list.id))),
    };
  });

  async function findDestination(workspaceId: string, into: unknown) {
    if (into === undefined) {
      return null;
    }
    const list = requireList(await findList(database, { workspaceId, sheetId: readListId(into) }));
    return requireList(list.isLive ? undefined : { id: list.id, name: list.name });
  }

  server.get('/lists/builder', async (request): Promise<ListBuilder> => {
    const { into } = intoSchema.parse(request.query);
    const workspaceId = await requireWorkspace(request);
    const [destination, facts, usage] = await Promise.all([
      findDestination(workspaceId, into),
      findBuilderFacts(database, workspaceId),
      findUsage(database, { workspaceId, at: new Date() }),
    ]);
    const { allowanceMicros = null, spentMicros = 0, reservedMicros = 0 } = usage ?? {};
    const leftMicros =
      allowanceMicros === null ? null : allowanceMicros - spentMicros - reservedMicros;
    return {
      ...facts,
      creditsLeft: leftMicros === null ? null : Math.max(0, roundCreditsDown(leftMicros)),
      storeSeconds,
      into: destination,
    };
  });
}

export function registerListRoutes(server: FastifyInstance, options: ListRouteOptions) {
  const { database, requireWorkspace, signalWithStart } = options;
  const actions = createListActions(options);
  registerReadingRoutes(server, options);

  server.post('/lists', async (request, reply) => {
    const list = newListSchema.parse(request.body);
    const id = await actions.create(await requireWorkspace(request), list);
    reply.code(201);
    return { id };
  });

  server.post('/lists/:listId/people', async (request, reply) => {
    const listId = readListId(parametersSchema.parse(request.params).listId);
    const people = addPeopleSchema.parse(request.body);
    const id = await actions.addPeople(await requireWorkspace(request), { listId }, people);
    reply.code(201);
    return { id };
  });

  server.post('/lists/:listId/companies', async (request, reply) => {
    const listId = readListId(parametersSchema.parse(request.params).listId);
    const companies = addCompaniesSchema.parse(request.body);
    const id = await actions.addCompanies(await requireWorkspace(request), { listId }, companies);
    reply.code(201);
    return { id };
  });

  server.post('/lists/:listId/stop-adding', async (request, reply) => {
    const sheetId = readListId(parametersSchema.parse(request.params).listId);
    const workspaceId = await requireWorkspace(request);
    const isStopped = await cancelListBuild(database, { workspaceId, sheetId });
    requireList(isStopped ? { id: sheetId } : undefined);
    return reply.code(204).send();
  });

  server.get('/lists/:listId/uses', async (request): Promise<ListUses> => {
    const sheetId = readListId(parametersSchema.parse(request.params).listId);
    const list = { workspaceId: await requireWorkspace(request), sheetId };
    requireList(await findList(database, list));
    return findListUses(database, list);
  });

  server.patch('/lists/:listId', async (request) => {
    const sheetId = readListId(parametersSchema.parse(request.params).listId);
    const { name } = renameSchema.parse(request.body);
    const workspaceId = await requireWorkspace(request);
    const isRenamed = await renameList(database, { workspaceId, sheetId, name });
    return requireList(isRenamed ? { id: sheetId } : undefined);
  });

  server.delete('/lists/:listId', async (request, reply) => {
    const sheetId = readListId(parametersSchema.parse(request.params).listId);
    const workspaceId = await requireWorkspace(request);
    const { endedRunIds } = requireList(await deleteList(database, { workspaceId, sheetId }));
    await Promise.all([
      signalLeadIndex(signalWithStart),
      ...endedRunIds.map((runId) => signalRun(signalWithStart, { workspaceId, runId })),
    ]);
    return reply.code(204).send();
  });

  server.post('/do-not-contact', async (request) => {
    const { listId, leadIds } = doNotContactRequestSchema.parse(request.body);
    const workspaceId = await requireWorkspace(request);
    const leads = { workspaceId, sheetId: listId, rowIds: leadIds };
    return { leadCount: requireList(await addLeadsToDoNotContact(database, leads)) };
  });
}
