import {
  createDetail,
  createFeed,
  createOptions,
  createPreview,
  createTrackedList,
  exampleNow,
  listId,
  siteId,
  writeId,
} from '../../tests/signal-example.ts';
import type { Answers } from '../leads/example-api.ts';
import { answerShell } from '../leads/example-lists.ts';

export const now = new Date(exampleNow);
export const hitId = writeId(1);
export const signalId = writeId(201);

export const oneList = createOptions().lists.filter(({ id }) => id === listId);

export function answerSignals(changes: Answers = {}): Answers {
  return {
    ...answerShell(),
    'GET /signals': { body: createFeed() },
    'GET /signals/tracked': { body: createTrackedList() },
    'GET /signals/options': { body: createOptions({ lists: oneList }) },
    [`GET /signals/hits/${hitId}`]: { body: createDetail() },
    'POST /signals/preview': { body: createPreview() },
    'POST /signals/seen': { status: 204, body: null },
    'POST /signals': { status: 201, body: { id: writeId(210) } },
    'GET /workflow-options/slack-channels': {
      body: [{ id: 'C1', name: 'sales', isPrivate: false }],
    },
    'GET /sites': {
      body: {
        isAdmin: true,
        appUrl: 'https://app.swiftwing.example',
        emailsFirstVisit: false,
        sites: [exampleSite],
      },
    },
    ...changes,
  };
}

export const exampleSite = {
  id: siteId,
  domain: 'kestrel.example',
  publicKey: 'sw_abcdefghijklmnopqrstuvwx',
  consent: 'always',
  readsForms: false,
  quietPaths: [],
  officeAddresses: [],
  createdAt: '2026-12-01T09:00:00.000Z',
  firstVisitAt: '2026-12-01T10:00:00.000Z',
  lastVisitAt: '2026-12-28T11:58:00.000Z',
  check: null,
  recentVisits: 1204,
  isFull: false,
  otherHosts: [],
  signals: [],
} as const;
