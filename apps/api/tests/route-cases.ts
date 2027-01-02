import { randomUUID } from 'node:crypto';
import type { RuleGroup } from '@swift-wing/shared';
import { companyQuery } from './open-tenants.ts';
import { describeSignal } from './describe-signal.ts';
import type { Tenant } from './open-tenants.ts';
import { createImportForm, titleRules } from './open-list-api.ts';

type Details = {
  body?: FormData | object;
  query?: string;
  owner?: number;
  stranger?: number;
  isAdminOnly?: true;
  needsNoWorkspace?: true;
  isPublic?: true;
};
export type RouteCase = Details & { route: string; method: string; path: string };

const everyLead = { kind: 'all' };
const include = { failed: false, notFound: false, found: false, typed: false };
const match = { name: true, email: true, phone: false };
const platforms = ['linkedin'];
const limitMicros = 100_000;
const returnTo = '/settings/integrations';
const open = { stranger: 200 };
const admin = { ...open, isAdminOnly: true } as const;
const isPublic = { needsNoWorkspace: true, isPublic: true } as const;
const choices = {
  runFinished: true,
  runPaused: true,
  failure: true,
  lowCredits: true,
  firstVisit: true,
};
const fields = [
  { index: 0, target: { kind: 'field', field: 'name' } },
  { index: 1, target: { kind: 'field', field: 'company' } },
];
const file = 'Name,Company\nTaken,Taken\n';
const leaveOut = { leaveOutKnown: false, leaveOutDoNotContact: false };
const people = { ...leaveOut, peopleCount: 1 };

function createCase(tenant: Tenant, route: string, details: Details = {}): RouteCase {
  const values = new Map<string, unknown>(
    Object.entries({ ...tenant, platform: 'linkedin', planKey: 'scale' }),
  );
  const [method = '', url = ''] = route.split(' ');
  const path = url.replaceAll(/:(\w+)/g, (_match, name: string) => String(values.get(name)));
  return { ...details, route, method, path: `${path}${details.query ?? ''}` };
}

function listRules(listId: string): RuleGroup {
  return {
    kind: 'group',
    id: 'top',
    match: 'all',
    rules: [{ kind: 'rule', id: 'a', field: 'list', operator: 'is', values: [listId] }],
  };
}

function readingCases(tenant: Tenant): [string, Details?][] {
  const { listId, rowId } = tenant;
  const notConnected = { owner: 409, stranger: 409 };
  return [
    ['GET /me', { ...open, needsNoWorkspace: true }],
    ['GET /data-source', { ...open, needsNoWorkspace: true }],
    ['GET /workspace', open],
    ['GET /workspace/settings', open],
    ['GET /workspace/deletion', { owner: 404 }],
    ['GET /workspace/deletion-preview', admin],
    ['GET /lists', open],
    ['GET /lists/builder', { query: `?into=${listId}` }],
    ['GET /lists/:listId'],
    ['GET /lists/:listId/rows'],
    ['GET /lists/:listId/live', { query: `?rows=${rowId}` }],
    ['GET /lists/:listId/rows/:rowId'],
    ['GET /lists/:listId/uses'],
    ['GET /lists/:listId/enrichment-options'],
    ['POST /lists/:listId/export', { body: { selection: everyLead } }],
    ['POST /lists/:listId/columns/:columnId/estimate', { body: { selection: everyLead, include } }],
    ['GET /imports/:importId'],
    ['GET /imports/:importId/left-out'],
    ['POST /imports/check', { query: `?listId=${listId}`, body: createImportForm('Name\nAda') }],
    ['GET /runs', open],
    ['GET /runs/:runId'],
    ['GET /people-searches/:searchId'],
    ['GET /companies/search/:companySearchId'],
    ['GET /tools', { owner: 503, stranger: 503, query: '?text=clay' }],
    ['POST /leads/preview', { ...open, body: { rules: listRules(listId) } }],
    ['GET /connections', open],
    ['GET /integrations', open],
    ['GET /connections/sign-ins/:signInId/accounts'],
    ['GET /audiences', open],
    ['GET /audiences/options', open],
    ['POST /audiences/estimate', { body: { listId, platforms, match, companyCountries: ['US'] } }],
    ['GET /audiences/:audienceId'],
    ['GET /audiences/:audienceId/syncs'],
    ['GET /workflows', open],
    ['GET /workflows/:workflowId'],
    ['GET /workflows/:workflowId/steps/:stepId/failures'],
    ['GET /workflow-tests/:testId'],
    ['GET /workflow-options', open],
    ['GET /workflow-options/leads', { ...open, query: `?sheetId=${listId}` }],
    ['GET /workflow-options/by-hand', { ...open, query: `?sheetId=${listId}` }],
    ['GET /workflow-options/slack-channels', notConnected],
    ['GET /workflow-options/hubspot-properties', notConnected],
    ['GET /signals', open],
    ['GET /signals/tracked', open],
    ['GET /signals/options', open],
    ['GET /signals/hits/:hitId'],
    ['GET /sites', open],
    ['GET /site-scripts/:publicKey', { ...open, ...isPublic }],
    ['GET /billing', { ...open, query: '?invoices=all' }],
    ['GET /billing/plans/:planKey/preview', admin],
    ['GET /billing/invoices/:paymentId/file', { isAdminOnly: true }],
  ];
}

function changingCases(tenant: Tenant): [string, Details?][] {
  const { companyColumnId, definition, listId, name, nameColumnId, openSignIn, rowId } = tenant;
  const requestId = randomUUID();
  const repeat = { acceptRepeatCharge: false };
  const lookup = {
    output: 'phone_number',
    inputs: { name: nameColumnId, company: companyColumnId },
  };
  const audience = {
    name: 'New',
    platforms,
    match,
    hasPermission: true,
    hasGooglePermission: false,
  };
  const purchase = { credits: 1000, amount: 1000, requestId, useSavedMethod: false };
  return [
    ['PATCH /workspace/settings', { ...open, body: { emails: choices } }],
    [
      'POST /lists',
      {
        ...{ owner: 201, stranger: 201 },
        body: {
          ...{ source: 'leads', requestId, name: 'Copy', isLive: true },
          rules: listRules(listId),
        },
      },
    ],
    [
      'POST /lists/:listId/people',
      { owner: 201, body: { ...people, requestId, rules: titleRules('Buyer') } },
    ],
    [
      'POST /lists/:listId/companies',
      {
        owner: 409,
        body: { ...leaveOut, companyCount: 1, requestId: randomUUID(), query: companyQuery },
      },
    ],
    ['PATCH /lists/:listId', { body: { name: `${name} partners` } }],
    ['POST /do-not-contact', { body: { listId, leadIds: [rowId] } }],
    ['POST /lists/:listId/rows/:rowId/cells/:columnId/retry', { body: repeat }],
    ['PATCH /lists/:listId/rows/:rowId/cells/:columnId', { body: { value: 'x@example.com' } }],
    ['POST /lists/:listId/enrichment-columns', { owner: 201, body: lookup }],
    ['PATCH /lists/:listId/columns/:columnId', { body: { name: 'Address' } }],
    [
      'POST /lists/:listId/columns/:columnId/runs',
      { owner: 201, body: { selection: everyLead, include, limitMicros } },
    ],
    ['POST /runs/:runId/pause'],
    ['POST /runs/:runId/resume', { owner: 409 }],
    ['POST /runs/:runId/raise-limit', { owner: 409, body: { limitMicros: 200_000 } }],
    ['POST /runs/:runId/end'],
    ['POST /runs/:runId/retry', { owner: 409, body: repeat }],
    [
      'POST /imports',
      {
        owner: 201,
        body: createImportForm(file, { listId, requestId, columns: fields }),
      },
    ],
    [
      'POST /people-searches',
      { owner: 503, stranger: 503, body: { ...people, rules: titleRules('Another buyer') } },
    ],
    ['POST /companies/search', { ...open, body: { query: companyQuery } }],
    ['POST /connections/:platform/sign-ins', { owner: 201, stranger: 201, body: { returnTo } }],
    ['POST /connections/sign-ins/complete', { stranger: 403, body: openSignIn.callback }],
    ['POST /connections/sign-ins/:signInId/account', { owner: 409, body: { accountId: 'none' } }],
    ['POST /connections/sign-ins/:signInId/cancel', { owner: 204, stranger: 204 }],
    [
      'POST /audiences',
      { owner: 201, body: { ...audience, companyCountries: ['US'], listId, requestId } },
    ],
    ['POST /audiences/:audienceId/pause', { owner: 204 }],
    ['POST /audiences/:audienceId/resume', { owner: 204 }],
    ['POST /audiences/:audienceId/syncs', { owner: 202 }],
    [
      'POST /audiences/:audienceId/settings',
      { owner: 204, body: { ...audience, name: 'Changed' } },
    ],
    ['POST /audiences/:audienceId/removals', { owner: 202 }],
    ['POST /audiences/:audienceId/delete', { owner: 204 }],
    [
      'POST /workflows',
      { owner: 201, stranger: 422, body: { requestId, name: 'New', definition } },
    ],
    ['PUT /workflows/:workflowId', { body: { baseVersion: 1, definition } }],
    ['PATCH /workflows/:workflowId', { body: { name: 'Renamed' } }],
    ['POST /workflows/:workflowId/steps/:stepId/send-again', { owner: 202, body: { version: 1 } }],
    [
      'POST /workflows/:workflowId/starts',
      {
        owner: 202,
        body: { requestId, sheetId: listId, selection: { kind: 'rows', rowIds: [rowId] } },
      },
    ],
    [
      'POST /workflow-tests',
      {
        ...{ owner: 409, stranger: 422 },
        body: { requestId, workflowId: null, definition, sheetId: listId, rowId },
      },
    ],
    [
      'POST /billing/plan',
      {
        ...{ owner: 409, stranger: 409, isAdminOnly: true },
        body: { planKey: 'scale', prorationDate: null, amountDue: 1 },
      },
    ],
    ['POST /billing/plan/keep', admin],
    ['POST /billing/credits', { ...admin, owner: 409, stranger: 409, body: purchase }],
    ['POST /billing/portal', { ...admin, body: { purpose: 'card' } }],
    ['POST /billing/open-invoice', { ...admin, owner: 409, stranger: 409 }],
    ['POST /connections/:connectionId/disconnect', { owner: 204, isAdminOnly: true }],
    ['POST /webhooks/stripe', { owner: 400, stranger: 400, ...isPublic, body: {} }],
    [
      'POST /webhooks/calendly/:subscriptionId',
      { owner: 401, stranger: 401, ...isPublic, body: {} },
    ],
    ['POST /collect', { owner: 204, stranger: 204, ...isPublic, body: {} }],
    [
      'POST /signals',
      { owner: 201, stranger: 422, body: { ...describeSignal(tenant), requestId } },
    ],
    ['POST /signals/preview', { stranger: 422, body: describeSignal(tenant) }],
    ['POST /signals/seen', { owner: 204, stranger: 204 }],
    ['POST /signals/hits/:hitId/wrong', { owner: 204 }],
    ['PATCH /signals/:signalId', { owner: 204, stranger: 422, body: describeSignal(tenant) }],
    ['POST /signals/:signalId/switch', { owner: 204, body: { enabled: false } }],
    ['DELETE /signals/:signalId', { owner: 204 }],
    ['POST /sites', { ...admin, owner: 201, stranger: 201, body: { domain: 'new.example' } }],
    ['PATCH /sites/:siteId', { owner: 204, isAdminOnly: true, body: { readsForms: true } }],
    ['POST /sites/:siteId/check'],
    ['DELETE /sites/:siteId', { owner: 204, isAdminOnly: true }],
    ['DELETE /workflows/:workflowId', { owner: 204 }],
    ['DELETE /lists/:listId/columns/:columnId'],
    ['POST /lists/:listId/rows/delete', { body: { selection: { kind: 'rows', rowIds: [rowId] } } }],
    ['POST /lists/:listId/stop-adding', { owner: 204 }],
    ['DELETE /lists/:listId', { owner: 204 }],
    [
      'POST /workspace/delete',
      { owner: 204, stranger: 400, isAdminOnly: true, body: { name: `Workspace org_${name}` } },
    ],
    ['POST /workspace/restore', { ...admin, owner: 204, stranger: 204 }],
  ];
}

export function openRouteCases(tenant: Tenant): RouteCase[] {
  return [...readingCases(tenant), ...changingCases(tenant)].map(([route, details]) =>
    createCase(tenant, route, details),
  );
}

function watchTools({ listId: sheetId, siteId }: Tenant) {
  const settings = { kind: 'technology_changed', sheetId, technologies: ['zid'], change: 'any' };
  return { ...describeSignal({ listId: sheetId, siteId }), settings };
}

function listMixedSignals(owner: Tenant, stranger: Tenant) {
  const own = describeSignal(stranger);
  return [
    { ...own, sheetId: owner.listId },
    { ...own, settings: { ...own.settings, siteId: owner.siteId } },
    { ...own, leaveOutSheetIds: [owner.listId] },
    { ...own, actions: [{ type: 'start_workflow', workflowId: owner.workflowId }] },
    { ...own, actions: [{ type: 'add_to_audience', audienceId: owner.audienceId }] },
  ];
}

export function openMixedCases(owner: Tenant, stranger: Tenant): RouteCase[] {
  const requestId = randomUUID();
  const { columnId, companyColumnId, definition, listId, nameColumnId, rowId, runId } = owner;
  const { listId: ownListId, rowId: ownRowId } = stranger;
  const rows = { selection: { kind: 'rows', rowIds: [rowId] } };
  const cell = 'PATCH /lists/:listId/rows/:rowId/cells/:columnId';
  const retry = 'POST /lists/:listId/rows/:rowId/cells/:columnId/retry';
  const repeat = { acceptRepeatCharge: false };
  const own = (route: string, details: Details, foreign: Partial<Tenant> = {}) =>
    createCase({ ...stranger, ...foreign }, route, details);
  return [
    own('GET /lists/:listId/rows/:rowId', {}, { rowId }),
    own('POST /audiences/estimate', {
      body: { listId: ownListId, platforms, match, audienceId: owner.audienceId },
    }),
    own('GET /lists/:listId/live', { ...open, query: `?rows=${rowId}` }),
    own(cell, { body: { value: 'Taken' } }, { rowId }),
    own(cell, { body: { value: 'Taken' } }, { columnId: nameColumnId }),
    own(retry, { body: repeat }, { rowId }),
    own(retry, { body: repeat }, { columnId }),
    own('POST /lists/:listId/rows/delete', { ...open, body: rows }),
    own('POST /lists/:listId/export', { ...open, body: rows }),
    own('POST /do-not-contact', { ...open, body: { listId: ownListId, leadIds: [rowId] } }),
    own('POST /lists/:listId/enrichment-columns', {
      stranger: 400,
      body: { output: 'phone_number', inputs: { name: nameColumnId, company: companyColumnId } },
    }),
    own('PATCH /lists/:listId/columns/:columnId', { body: { name: 'Taken' } }, { columnId }),
    own('DELETE /lists/:listId/columns/:columnId', {}, { columnId }),
    own('POST /lists/:listId/columns/:columnId/estimate', { ...open, body: { ...rows, include } }),
    own('POST /lists/:listId/columns/:columnId/runs', {
      stranger: 409,
      body: { ...rows, include, limitMicros },
    }),
    own('POST /runs/:runId/raise-limit', { body: { limitMicros } }, { runId }),
    own('POST /imports', {
      stranger: 400,
      body: createImportForm('Name,Company,Role\nTaken,Taken,Taken\n', {
        ...{ listId: ownListId, requestId },
        columns: [...fields, { index: 2, target: { kind: 'column', columnId: nameColumnId } }],
      }),
    }),
    own('POST /imports', {
      stranger: 400,
      body: createImportForm(file, {
        ...{ listId: ownListId, requestId: owner.importRequestId },
        columns: fields,
      }),
    }),
    own('POST /workflow-tests', {
      body: {
        ...{ requestId, workflowId: null, sheetId: ownListId, rowId },
        definition: stranger.definition,
      },
    }),
    own('POST /workflow-tests', {
      body: {
        ...{ requestId, workflowId: owner.workflowId, sheetId: ownListId, rowId: ownRowId },
        definition: stranger.definition,
      },
    }),
    own('POST /workflows/:workflowId/starts', {
      stranger: 202,
      body: { requestId, sheetId: ownListId, selection: { kind: 'rows', rowIds: [rowId] } },
    }),
    own('POST /workflows/:workflowId/starts', {
      stranger: 202,
      body: { requestId, sheetId: listId, selection: { kind: 'rows', rowIds: [rowId] } },
    }),
    own('PUT /workflows/:workflowId', { stranger: 422, body: { baseVersion: 1, definition } }),
    own('POST /workflows', {
      stranger: 409,
      body: { requestId: owner.workflowId, name: 'Taken', definition: stranger.definition },
    }),
    own('PUT /workflows/:workflowId', {
      stranger: 422,
      body: {
        baseVersion: 1,
        definition: {
          ...stranger.definition,
          start: { type: 'signal_happens', sheetId: null, signalId: owner.signalId },
        },
      },
    }),
    ...listMixedSignals(owner, stranger).flatMap((body) => [
      own('POST /signals', { stranger: 422, body: { ...body, requestId } }),
      own('PATCH /signals/:signalId', { stranger: 422, body }),
    ]),
    own('POST /signals', { stranger: 422, body: { ...watchTools(owner), requestId } }),
    own('POST /signals/preview', { stranger: 422, body: watchTools(owner) }),
    own('PATCH /signals/:signalId', { body: describeSignal(stranger) }, owner),
    own('POST /signals', {
      stranger: 409,
      body: { ...describeSignal(stranger), requestId: owner.signalId },
    }),
    own('POST /signals/preview', {
      ...open,
      body: { ...describeSignal(stranger), leaveOutSheetIds: [listId] },
    }),
  ];
}
