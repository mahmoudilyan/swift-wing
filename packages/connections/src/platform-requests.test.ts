import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import type { AdPlatformName } from './platform-error.ts';
import { startFakeSession } from './testing/start-fake-session.ts';
import type { FakeSession } from './testing/start-fake-session.ts';

const reference = '01977d3c-4b52-7c1e-9a55-1f0c2a9d7e11';
const ada = {
  name: 'Ada Lovelace',
  company: 'Analytical Engines',
  jobTitle: 'Founder',
  email: 'ada@example.com',
  phone: '030 123456',
  countryCode: 'DE',
};

let session: FakeSession;

beforeAll(async () => {
  session = await startFakeSession();
});

beforeEach(() => {
  session.fake.clearInterruptions();
  session.reports.length = 0;
  for (const name of ['linkedin', 'meta', 'google_ads'] as const) {
    for (const { id } of session.fake.listAudiences(name)) session.fake.deleteAudience(name, id);
  }
});

afterAll(async () => {
  await session.fake.stop();
});

async function setUp(name: AdPlatformName, audienceName = 'Freight buyers') {
  const platform = session.platforms[name];
  const { tokens, person } = await session.signIn(name);
  const { accessToken } = tokens;
  const [account] = await platform.listAccounts({ accessToken, personId: person.id });
  if (!account) throw new Error('No account');
  const access = { accessToken, accountId: account.id, loginAccountId: account.loginAccountId };
  const audienceId = await platform.createAudience({ ...access, reference, name: audienceName });
  const details = platform.toMatchDetails({ lead: ada, memberId: 'member-1' });
  if (!details) throw new Error('Not usable');
  return { access, audienceId, details, platform, target: { ...access, audienceId } };
}

function readLastBody(): unknown {
  return JSON.parse(session.fake.requests.at(-1)?.body ?? 'null');
}

function readLastRequest() {
  const request = session.fake.requests.at(-1);
  if (!request) throw new Error('No request');
  return request;
}

describe('LinkedIn', () => {
  test('gets the documented headers and people', async () => {
    const { details, platform, target } = await setUp('linkedin');
    await platform.addPeople({ ...target, people: [details] });
    expect(readLastRequest()).toMatchObject({
      method: 'POST',
      path: `/rest/dmpSegments/${target.audienceId}/users`,
      headers: {
        authorization: `Bearer ${target.accessToken}`,
        'linkedin-version': '202611',
        'x-restli-method': 'BATCH_CREATE',
        'x-restli-protocol-version': '2.0.0',
      },
    });
    expect(readLastBody()).toEqual({
      elements: [
        {
          action: 'ADD',
          userIds: [{ idType: 'SHA256_EMAIL', idValue: details.emailHash }],
          firstName: 'Ada',
          lastName: 'Lovelace',
          title: 'Founder',
          company: 'Analytical Engines',
          country: 'DE',
        },
      ],
    });
  });

  test('names the people it refused', async () => {
    const { details, platform, target } = await setUp('linkedin');
    const refused = { ...details, memberId: 'member-2', emailHash: 'not a hash' };
    await expect(platform.addPeople({ ...target, people: [details, refused] })).resolves.toEqual({
      refusedMemberIds: ['member-2'],
      requestId: undefined,
    });
  });

  test('names the people it did not take out, but not those who were not there', async () => {
    const { details, platform, target } = await setUp('linkedin');
    const people = [400, 404, 201].map((status) => ({ ...details, memberId: `status ${status}` }));
    const body = { elements: [{ status: 400 }, { status: 404 }, { status: 201 }] };
    for (const [send, refusedMemberIds] of [
      [platform.removePeople, ['status 400']],
      [platform.addPeople, ['status 400', 'status 404']],
    ] as const) {
      session.fake.interrupt({
        platform: 'linkedin',
        path: /users/,
        answer: { status: 200, body },
      });
      await expect(send({ ...target, people })).resolves.toMatchObject({ refusedMemberIds });
    }
  });

  test.each([
    { elements: [{ status: 201 }] },
    { elements: [{ status: 201 }, { status: 503 }] },
    { elements: [{ status: 201 }, { status: 429 }] },
  ])('sends the batch again after %j', async (body) => {
    const { details, platform, target } = await setUp('linkedin');
    session.fake.interrupt({ platform: 'linkedin', path: /users$/, answer: { status: 200, body } });
    const people = [details, { ...details, memberId: 'member-2' }];
    await expect(platform.addPeople({ ...target, people })).rejects.toMatchObject({
      kind: 'temporary',
    });
  });

  test('has room for 1,000 audiences', async () => {
    const { access, platform } = await setUp('linkedin');
    session.fake.interrupt({
      platform: 'linkedin',
      method: 'POST',
      path: /dmpSegments$/,
      answer: { status: 429, body: { status: 429, code: 'SEGMENT_LIMIT_EXCEEDED' } },
    });
    await expect(
      platform.createAudience({ ...access, reference, name: 'One more' }),
    ).rejects.toMatchObject({ kind: 'too_many_audiences', platformCode: 'SEGMENT_LIMIT_EXCEEDED' });
  });

  test('says when an audience has to be sent again', async () => {
    const { details, platform, target } = await setUp('linkedin');
    const read = () => platform.readResult({ ...target, requestIds: [], usableCount: 1 });
    await platform.addPeople({ ...target, people: [details] });
    for (const status of ['archived', 'expired'] as const) {
      session.fake.setResult('linkedin', target.audienceId, { status });
      await expect(read()).resolves.toEqual({ status: 'expired' });
    }
    await platform.addPeople({ ...target, people: [details] });
    await expect(read()).resolves.toEqual({ status: 'waiting' });
    session.fake.setResult('linkedin', target.audienceId, { status: 'failed' });
    await expect(read()).rejects.toMatchObject({ kind: 'refused' });
  });
});

describe('Meta', () => {
  test('gets a proof with every call and nothing readable about a person', async () => {
    const { details, platform, target } = await setUp('meta');
    await platform.addPeople({ ...target, people: [details] });
    const request = readLastRequest();
    expect(request.query.get('appsecret_proof')).toMatch(/^[0-9a-f]{64}$/);
    expect(request.query.has('access_token')).toBe(false);
    const payload = new URLSearchParams(request.body).get('payload') ?? '';
    expect(JSON.parse(payload)).toEqual({
      schema: ['EXTERN_ID', 'EMAIL', 'PHONE'],
      data: [['member-1', details.emailHash, details.phoneHash]],
    });
  });

  test('says that only the customer collected the people of an audience', async () => {
    await setUp('meta', 'Own people');
    const form = new URLSearchParams(readLastRequest().body);
    expect(form.get('customer_file_source')).toBe('USER_PROVIDED_ONLY');
  });

  test('finds its audience beyond the first page', async () => {
    const { access, audienceId, platform } = await setUp('meta');
    for (let number = 0; number < 200; number += 1) {
      await platform.createAudience({ ...access, reference: `other-${number}`, name: 'Other' });
    }
    await expect(platform.findAudience({ ...access, reference })).resolves.toBe(audienceId);
    await expect(
      platform.findAudience({ ...access, reference: 'other-199' }),
    ).resolves.toBeTruthy();
    expect(readLastRequest().query.get('after')).toBe('200');
  });

  test('reports how many entries were invalid', async () => {
    const { details, platform, target } = await setUp('meta');
    const people = [details, { ...details, memberId: 'member-2', emailHash: 'not a hash' }];
    await expect(platform.addPeople({ ...target, people })).resolves.toEqual({
      refusedMemberIds: [],
      requestId: undefined,
    });
    expect(session.reports).toEqual([
      {
        platform: 'meta',
        operation: 'addPeople',
        event: 'entries_refused',
        count: 1,
        platformCode: undefined,
      },
    ]);
  });

  test('says when it stopped an audience', async () => {
    const { platform, target } = await setUp('meta');
    session.fake.setResult('meta', target.audienceId, { status: 'flagged' });
    await expect(
      platform.readResult({ ...target, requestIds: [], usableCount: 1 }),
    ).rejects.toMatchObject({ kind: 'blocked' });
  });
});

describe('Google Ads', () => {
  test('claims no agreement, and gets the terms with additions only and hashes alone', async () => {
    const { access, details, platform, target } = await setUp('google_ads', 'Terms');
    const destinations = [
      {
        operatingAccount: { accountType: 'GOOGLE_ADS', accountId: access.accountId },
        productDestinationId: target.audienceId,
      },
    ];
    const audienceMembers = [
      {
        userData: {
          userIdentifiers: [
            { emailAddress: details.emailHash },
            { phoneNumber: details.phoneHash },
          ],
        },
      },
    ];
    await platform.addPeople({ ...target, people: [details] });
    expect(readLastBody()).toEqual({
      destinations,
      audienceMembers,
      encoding: 'HEX',
      termsOfService: { customerMatchTermsOfServiceStatus: 'ACCEPTED' },
    });
    await platform.removePeople({ ...target, people: [details] });
    expect(readLastBody()).toEqual({ destinations, audienceMembers, encoding: 'HEX' });
  });

  test('says for each person in one request whether they agreed, and only when adding', async () => {
    const { details, platform, target } = await setUp('google_ads', 'Agreed');
    const silent = {
      ...details,
      memberId: 'silent',
      emailHash: 'a'.repeat(64),
      phoneHash: undefined,
    };
    const people = [{ ...details, agreedOn: '2026-04-03' }, silent];
    const before = session.fake.requests.length;
    const consent = { adUserData: 'CONSENT_GRANTED', adPersonalization: 'CONSENT_GRANTED' };
    const silentPerson = { userData: { userIdentifiers: [{ emailAddress: silent.emailHash }] } };

    await platform.addPeople({ ...target, people });
    expect(session.fake.requests).toHaveLength(before + 1);
    expect(readLastBody()).toMatchObject({ audienceMembers: [{ consent }, {}] });
    expect(readLastBody()).toHaveProperty('audienceMembers.1', silentPerson);
    expect(JSON.stringify(readLastBody())).not.toContain('2026-04-03');

    await platform.removePeople({ ...target, people });
    expect(readLastBody()).toMatchObject({ audienceMembers: [{}, silentPerson] });
    expect(JSON.stringify(readLastBody())).not.toContain('CONSENT');
  });

  test('has a fake that takes only a yes, and only for a person', async () => {
    const { access, details, target } = await setUp('google_ads', 'Strict');
    const url = `${session.fake.environment.GOOGLE_DATA_MANAGER_URL}/v1/audienceMembers:ingest`;
    const granted = { adUserData: 'CONSENT_GRANTED', adPersonalization: 'CONSENT_GRANTED' };
    const person = { userData: { userIdentifiers: [{ emailAddress: details.emailHash }] } };
    const ingest = async (member: object, extra: object = {}) => {
      const response = await fetch(url, {
        method: 'POST',
        headers: { authorization: `Bearer ${access.accessToken}` },
        body: JSON.stringify({
          destinations: [
            {
              operatingAccount: { accountType: 'GOOGLE_ADS', accountId: access.accountId },
              productDestinationId: target.audienceId,
            },
          ],
          audienceMembers: [member],
          encoding: 'HEX',
          termsOfService: { customerMatchTermsOfServiceStatus: 'ACCEPTED' },
          ...extra,
        }),
      });
      return response.status;
    };
    await expect(ingest(person)).resolves.toBe(200);
    await expect(ingest({ ...person, consent: granted })).resolves.toBe(200);
    for (const consent of [
      { ...granted, adUserData: 'CONSENT_DENIED' },
      { ...granted, adPersonalization: 'CONSENT_DENIED' },
      { adUserData: 'CONSENT_GRANTED' },
    ]) {
      await expect(ingest({ ...person, consent })).resolves.toBe(400);
    }
    await expect(ingest(person, { consent: granted })).resolves.toBe(400);
  });

  test('checks people first, because one bad member fails a whole request', async () => {
    const { details, platform, target } = await setUp('google_ads', 'Checked');
    const bad = { ...details, memberId: 'member-2', emailHash: 'ada@example.com' };
    const sent = await platform.addPeople({ ...target, people: [bad, details] });
    expect(sent.refusedMemberIds).toEqual(['member-2']);
    expect(readLastRequest().body).not.toContain('ada@example.com');
    const count = session.fake.requests.length;
    await expect(platform.addPeople({ ...target, people: [bad] })).resolves.toEqual({
      refusedMemberIds: ['member-2'],
      requestId: undefined,
    });
    expect(session.fake.requests).toHaveLength(count);
  });

  test('takes another name when one is in use, once', async () => {
    const { access, platform } = await setUp('google_ads', 'Taken');
    const make = (other: string) =>
      platform.createAudience({ ...access, reference: other, name: 'Taken' });
    const second = await make('beef0000-second');
    const names = () => session.fake.listAudiences('google_ads').map(({ name }) => name);
    expect(names()).toContain('Taken (Swiftwing beef)');
    await expect(make('beef1111-third')).rejects.toMatchObject({
      kind: 'refused',
      platformCode: 'DISPLAY_NAME_ALREADY_USED',
    });
    await platform.deleteAudience({ ...access, audienceId: second });
    const third = await platform.createAudience({ ...access, reference: 'third', name: 'Third' });
    await platform.renameAudience({ ...access, audienceId: third, name: 'Taken' });
    expect(names()).toContain(`Taken (Swiftwing ${third.slice(-4)})`);
  });

  describe('results', () => {
    async function readAfter(name: string, statuses: readonly unknown[], rate?: number) {
      const { platform, target } = await setUp('google_ads', name);
      session.fake.setMatchRate(rate);
      const requestIds = statuses.map((status, index) => {
        session.fake.interrupt({
          platform: 'google_ads',
          path: /requestStatus:retrieve$/,
          answer: { status: 200, body: { requestStatusPerDestination: [status] } },
        });
        return `request-${index}`;
      });
      session.fake.interrupt({
        platform: 'google_ads',
        method: 'GET',
        path: /userLists\/\d+$/,
        answer: {
          status: 200,
          body: {
            id: target.audienceId,
            ingestedUserListInfo: { contactIdInfo: { matchRatePercentage: rate } },
          },
        },
      });
      return platform.readResult({ ...target, requestIds, usableCount: 1000 });
    }

    function describeErrors(requestStatus: string, reason: string) {
      return { requestStatus, errorInfo: { errorCounts: [{ reason, recordCount: '7' }] } };
    }

    test('wait for every request and for a match rate', async () => {
      const success = { requestStatus: 'SUCCESS' };
      const processing = { requestStatus: 'PROCESSING' };
      await expect(readAfter('Wait 1', [success, processing], 50)).resolves.toEqual({
        status: 'waiting',
      });
      session.fake.clearInterruptions();
      await expect(readAfter('Wait 2', [success, success])).resolves.toEqual({ status: 'waiting' });
      session.fake.clearInterruptions();
      await expect(readAfter('Wait 3', [success, success], 52)).resolves.toEqual({
        status: 'ready',
        matchedCount: 520,
        isExact: false,
      });
    });

    test('count a partial success and report its errors', async () => {
      const reason = 'PROCESSING_ERROR_REASON_INVALID_FORMAT';
      const partial = describeErrors('PARTIAL_SUCCESS', reason);
      await expect(readAfter('Partial', [partial], 9)).resolves.toMatchObject({
        status: 'too_small',
        matchedCount: 90,
      });
      expect(session.reports).toEqual([
        {
          platform: 'google_ads',
          operation: 'readResult',
          event: 'entries_refused',
          count: 7,
          platformCode: reason,
        },
      ]);
    });

    test('fail when Google refused everybody', async () => {
      const failed = describeErrors('FAILED', 'PROCESSING_ERROR_REASON_NO_CONSENT');
      await expect(readAfter('Failed', [failed], 50)).rejects.toMatchObject({
        kind: 'refused',
        platformCode: 'PROCESSING_ERROR_REASON_NO_CONSENT',
      });
    });

    test('ask to send again when the list was too new', async () => {
      const reason = 'PROCESSING_ERROR_REASON_DESTINATION_TOO_RECENTLY_CREATED';
      const failed = describeErrors('FAILED', reason);
      await expect(readAfter('Too new', [failed], 50)).resolves.toEqual({ status: 'expired' });
    });

    test('do not need requests Google has forgotten', async () => {
      const { platform, target } = await setUp('google_ads', 'Forgotten');
      session.fake.setResult('google_ads', target.audienceId, { status: 'waiting' });
      session.fake.interrupt({
        platform: 'google_ads',
        path: /requestStatus:retrieve$/,
        answer: {
          status: 400,
          body: {
            error: {
              status: 'INVALID_ARGUMENT',
              details: [{ fieldViolations: [{ reason: 'REQUEST_TOO_OLD' }] }],
            },
          },
        },
      });
      await expect(
        platform.readResult({ ...target, requestIds: ['old'], usableCount: 1 }),
      ).resolves.toEqual({ status: 'waiting' });
    });
  });
});
