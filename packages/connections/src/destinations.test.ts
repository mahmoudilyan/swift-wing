import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import type { HubspotContact } from './destination.ts';
import { startFakeSession } from './testing/start-fake-session.ts';
import type { FakeSession } from './testing/start-fake-session.ts';

let session: FakeSession;
let hubspotToken = '';
let slackToken = '';

beforeAll(async () => {
  session = await startFakeSession();
  hubspotToken = (await session.signIn('hubspot')).tokens.accessToken;
  slackToken = (await session.signIn('slack')).tokens.accessToken;
});

beforeEach(() => {
  session.fake.clearInterruptions();
  session.fake.contacts.clear();
  session.fake.messages.length = 0;
  session.fake.changeContactRules({ requiredProperties: [], refusedValues: {} });
});

afterAll(async () => {
  await session.fake.stop();
});

function createContact(number: number, properties: Record<string, string> = {}): HubspotContact {
  return { traceId: `trace-${number}`, email: `ada${number}@example.com`, properties };
}

function upsert(contacts: readonly HubspotContact[]) {
  return session.hubspot.upsertContacts({ accessToken: hubspotToken, contacts });
}

function post(text = 'New lead', channelId = 'C0SALES') {
  return session.slack.postMessage({ accessToken: slackToken, channelId, text });
}

const upsertPath = /batch\/upsert$/;

describe('HubSpot', () => {
  test('names the connected portal', async () => {
    await expect(session.hubspot.readPlace({ accessToken: hubspotToken })).resolves.toEqual({
      id: '47220915',
      name: 'kestrel-robotics.com',
    });
  });

  test('lists the properties that can be written', async () => {
    const properties = await session.hubspot.listContactProperties({ accessToken: hubspotToken });
    expect(properties).toContainEqual({ name: 'jobtitle', label: 'Job title' });
    const names = properties.map(({ name }) => name);
    expect(names).not.toContain('createdate');
    expect(names).not.toContain('hs_object_id');
  });

  test('creates, then updates, and leaves out blank values', async () => {
    const ok = { property: undefined, platformCode: undefined };
    const contact = createContact(1, { company: 'Engines', phone: ' ' });
    await expect(upsert([contact])).resolves.toEqual([
      { traceId: 'trace-1', outcome: 'created', ...ok },
    ]);
    await expect(upsert([contact])).resolves.toEqual([
      { traceId: 'trace-1', outcome: 'updated', ...ok },
    ]);
    expect([...session.fake.contacts.values()]).toEqual([
      { email: 'ada1@example.com', company: 'Engines' },
    ]);
  });

  test('names the property a contact was refused for, and saves the others', async () => {
    session.fake.changeContactRules({
      requiredProperties: ['country'],
      refusedValues: { jobtitle: ['Wizard'] },
    });
    const country = { country: 'Germany' };
    await expect(
      upsert([
        createContact(1, country),
        createContact(2),
        createContact(3, { ...country, jobtitle: 'Wizard' }),
      ]),
    ).resolves.toEqual([
      { traceId: 'trace-1', outcome: 'created', property: undefined, platformCode: undefined },
      {
        traceId: 'trace-2',
        outcome: 'refused',
        property: 'country',
        platformCode: 'REQUIRED_FIELD',
      },
      {
        traceId: 'trace-3',
        outcome: 'refused',
        property: 'jobtitle',
        platformCode: 'INVALID_OPTION',
      },
    ]);
    expect([...session.fake.contacts.keys()]).toEqual(['ada1@example.com']);
  });

  test('finds the one bad contact when HubSpot refuses the whole batch', async () => {
    const contacts = Array.from({ length: 4 }, (_, index) => createContact(index));
    const message =
      'Property values were not valid: [{"isValid":false,"error":"INVALID_EMAIL","name":"email"}]';
    session.fake.interrupt({
      platform: 'hubspot',
      path: upsertPath,
      times: 1,
      answer: { status: 400, body: { status: 'error', category: 'VALIDATION_ERROR', message } },
    });
    const results = await upsert(contacts);
    expect(results.map(({ outcome }) => outcome)).toEqual(
      Array.from({ length: 4 }, () => 'created'),
    );

    session.fake.interrupt({
      platform: 'hubspot',
      path: upsertPath,
      answer: { status: 400, body: { category: 'VALIDATION_ERROR', message } },
    });
    await expect(upsert([createContact(9)])).resolves.toEqual([
      {
        traceId: 'trace-9',
        outcome: 'refused',
        property: 'email',
        platformCode: 'INVALID_EMAIL',
      },
    ]);
  });

  test('takes a refusal without a category for a refusal', async () => {
    session.fake.interrupt({
      platform: 'hubspot',
      path: upsertPath,
      answer: { status: 400, body: { status: 'error', message: 'Not valid' } },
    });
    await expect(upsert([createContact(1)])).resolves.toEqual([
      { traceId: 'trace-1', outcome: 'refused', property: undefined, platformCode: undefined },
    ]);
  });

  test('leaves one contact after a lost answer', async () => {
    session.fake.interrupt({
      platform: 'hubspot',
      path: upsertPath,
      isChangeMade: true,
      answer: 'connection_lost',
    });
    await expect(upsert([createContact(1)])).rejects.toMatchObject({ kind: 'temporary' });
    await expect(upsert([createContact(1)])).resolves.toMatchObject([{ outcome: 'updated' }]);
    expect(session.fake.contacts.size).toBe(1);
  });

  test('takes at most 100 contacts', async () => {
    const contacts = Array.from({ length: 101 }, (_, index) => createContact(index));
    await expect(upsert(contacts)).rejects.toThrow(RangeError);
    await expect(upsert(contacts.slice(1))).resolves.toHaveLength(100);
    await expect(upsert([])).resolves.toEqual([]);
  });

  test('does not take a missing contact for a saved one', async () => {
    session.fake.interrupt({
      platform: 'hubspot',
      path: upsertPath,
      answer: { status: 200, body: { status: 'COMPLETE', results: [] } },
    });
    await expect(upsert([createContact(1)])).rejects.toMatchObject({
      kind: 'temporary',
      platformCode: 'incomplete_answer',
    });
  });
});

describe('Slack', () => {
  test('names the connected workspace', async () => {
    await expect(session.slack.readPlace({ accessToken: slackToken })).resolves.toEqual({
      id: 'T0KESTREL',
      name: 'Kestrel Robotics',
    });
  });

  test('lists every open channel over many pages', async () => {
    session.fake.setChannels([
      ...Array.from({ length: 450 }, (_, index) => ({
        id: `C${index}`,
        name: `channel-${index}`,
        isPrivate: index % 2 === 1,
      })),
      { id: 'COLD', name: 'old', isPrivate: false, isArchived: true },
      { id: 'C0SALES', name: 'sales', isPrivate: false },
    ]);
    const channels = await session.slack.listChannels({ accessToken: slackToken });
    expect(channels).toHaveLength(451);
    expect(channels[1]).toEqual({ id: 'C1', name: 'channel-1', isPrivate: true });
    expect(channels.map(({ id }) => id)).not.toContain('COLD');
  });

  test('posts a message', async () => {
    await expect(post('Ada &amp; Co')).resolves.toEqual({ outcome: 'posted' });
    expect(session.fake.messages).toEqual([{ channelId: 'C0SALES', text: 'Ada &amp; Co' }]);
  });

  test('never opens the links of a message', async () => {
    await post('https://stranger.example');
    const sent: unknown = JSON.parse(session.fake.requests.at(-1)?.body ?? '');
    expect(sent).toMatchObject({ unfurl_links: false, unfurl_media: false });
  });

  test.each(['channel_not_found', 'is_archived', 'not_in_channel'])(
    '%s means the channel is missing',
    async (error) => {
      session.fake.interrupt({
        platform: 'slack',
        path: /postMessage$/,
        answer: { status: 200, body: { ok: false, error } },
      });
      await expect(post()).resolves.toEqual({ outcome: 'channel_missing' });
    },
  );

  test('a limit means the message was certainly not sent', async () => {
    const path = /postMessage$/;
    const headers = { 'retry-after': '30' };
    const body = { ok: false, error: 'ratelimited' };
    session.fake.interrupt({ platform: 'slack', path, answer: { status: 429, headers, body } });
    await expect(post()).resolves.toEqual({ outcome: 'not_sent', retryAfterMs: 30_000 });
    session.fake.interrupt({ platform: 'slack', path, answer: { status: 200, body } });
    await expect(post()).resolves.toEqual({ outcome: 'not_sent', retryAfterMs: 60_000 });
    expect(session.fake.messages).toEqual([]);
  });

  test.each([
    ['a lost connection', 'connection_lost' as const],
    ['HTTP 503', { status: 503 }],
    ['fatal_error', { status: 200, body: { ok: false, error: 'fatal_error' } }],
    ['an answer that is not JSON', { status: 200 }],
  ])('after %s nobody knows, and it is not sent twice', async (_name, answer) => {
    session.fake.interrupt({
      platform: 'slack',
      path: /postMessage$/,
      isChangeMade: true,
      answer,
    });
    await expect(post()).resolves.toEqual({ outcome: 'unknown' });
    expect(session.fake.messages).toHaveLength(1);
  });

  test('a refused connection means the message was certainly not sent', async () => {
    const other = await startFakeSession();
    await other.fake.stop();
    await expect(
      other.slack.postMessage({ accessToken: 'any', channelId: 'C0SALES', text: 'New lead' }),
    ).resolves.toEqual({ outcome: 'not_sent', retryAfterMs: 60_000 });
  });

  test('passes on a lost sign-in and a refused message', async () => {
    await expect(
      session.slack.postMessage({ accessToken: 'unknown', channelId: 'C0SALES', text: 'Hi' }),
    ).rejects.toMatchObject({ kind: 'signed_out' });
    await expect(post('')).rejects.toMatchObject({ kind: 'refused', platformCode: 'no_text' });
  });
});
