import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import type { AdAccountAccess, LeadDetails, MatchDetails } from './ad-platform.ts';
import { readIdentifiers } from './match-keys.ts';
import { startFakeSession } from './testing/start-fake-session.ts';
import type { FakeSession } from './testing/start-fake-session.ts';

const names = ['linkedin', 'meta', 'google_ads'] as const;
type Name = (typeof names)[number];

const reference = '01977d3c-4b52-7c1e-9a55-1f0c2a9d7e11';
let session: FakeSession;

beforeAll(async () => {
  session = await startFakeSession();
});

beforeEach(() => {
  session.fake.clearInterruptions();
  session.fake.setMatchRate(undefined);
  for (const name of names) {
    for (const { id } of session.fake.listAudiences(name)) session.fake.deleteAudience(name, id);
  }
});

afterAll(async () => {
  await session.fake.stop();
});

async function open(name: Name) {
  const platform = session.platforms[name];
  const { tokens, person } = await session.signIn(name);
  const { accessToken } = tokens;
  const accounts = await platform.listAccounts({ accessToken, personId: person.id });
  const account = accounts.find(({ unusable }) => unusable === undefined);
  if (!account) throw new Error('No usable account');
  const access: AdAccountAccess = {
    accessToken,
    accountId: account.id,
    loginAccountId: account.loginAccountId,
  };
  return { access, accessToken, accounts, person, platform };
}

async function openWithAudience(name: Name) {
  const opened = await open(name);
  const created = { ...opened.access, reference, name: 'Freight buyers' };
  const audienceId = await opened.platform.createAudience(created);
  return { ...opened, audienceId, target: { ...opened.access, audienceId } };
}

function createLead(number: number): LeadDetails {
  return {
    name: `Ada Lovelace${number}`,
    company: `Engines ${number}`,
    jobTitle: undefined,
    email: `ada${number}@example.com`,
    phone: undefined,
    countryCode: 'DE',
  };
}

function toPerson(name: Name, number: number): MatchDetails {
  const memberId = `member-${number}`;
  const details = session.platforms[name].toMatchDetails({ lead: createLead(number), memberId });
  if (!details) throw new Error('Not usable');
  return details;
}

function toPeople(name: Name, count: number, first = 0) {
  return Array.from({ length: count }, (_, index) => toPerson(name, first + index));
}

function listEmails(name: Name) {
  return session.fake
    .listAudiences(name)
    .flatMap(({ people }) => people)
    .map((identifiers) => identifiers.find((identifier) => /^[0-9a-f]{64}$/.test(identifier)))
    .toSorted();
}

function hashesOf(people: readonly MatchDetails[]) {
  return people.map((person) => readIdentifiers(person)[0]).toSorted();
}

describe.each(names)('%s', (name) => {
  test('makes an audience once, finds it again and renames it', async () => {
    const { access, platform } = await open(name);
    await expect(platform.findAudience({ ...access, reference })).resolves.toBeUndefined();
    const audienceId = await platform.createAudience({ ...access, reference, name: 'Buyers' });
    await expect(platform.findAudience({ ...access, reference })).resolves.toBe(audienceId);
    await platform.renameAudience({ ...access, audienceId, name: 'Freight buyers' });
    expect(session.fake.listAudiences(name)).toEqual([
      {
        id: audienceId,
        accountId: access.accountId,
        name: 'Freight buyers',
        reference,
        people: [],
      },
    ]);
  });

  test('finds the audience whose making was never answered', async () => {
    const { access, platform } = await open(name);
    const input = { ...access, reference, name: 'Buyers' };
    session.fake.interrupt({
      platform: name,
      method: 'POST',
      path: /dmpSegments$|customaudiences$|userLists$/,
      isChangeMade: true,
      answer: 'connection_lost',
    });
    await expect(platform.createAudience(input)).rejects.toMatchObject({ kind: 'temporary' });
    const [made] = session.fake.listAudiences(name);
    expect(made).toBeDefined();
    await expect(platform.findAudience(input)).resolves.toBe(made?.id);
  });

  test('adds and removes people, and a repeat changes nothing', async () => {
    const { platform, target } = await openWithAudience(name);
    const people = toPeople(name, 5);
    for (let round = 0; round < 2; round += 1) {
      await expect(platform.addPeople({ ...target, people })).resolves.toMatchObject({
        refusedMemberIds: [],
      });
      expect(listEmails(name)).toEqual(hashesOf(people));
    }
    for (let round = 0; round < 2; round += 1) {
      await platform.removePeople({ ...target, people: people.slice(0, 2) });
      expect(listEmails(name)).toEqual(hashesOf(people.slice(2)));
    }
  });

  test('sends again after a lost answer without a second copy', async () => {
    const { platform, target } = await openWithAudience(name);
    const people = toPeople(name, 3);
    session.fake.interrupt({
      platform: name,
      path: /\/users$|audienceMembers:ingest$/,
      isChangeMade: true,
      answer: 'connection_lost',
    });
    const add = () => platform.addPeople({ ...target, people });
    await expect(add()).rejects.toMatchObject({ kind: 'temporary' });
    await add();
    expect(listEmails(name)).toEqual(hashesOf(people));
  });

  test('holds exactly the expected people after random changes', async () => {
    const { platform, target } = await openWithAudience(name);
    const expected = new Set<number>();
    let seed = 20_261_227;
    const random = (limit: number) => {
      seed = (seed * 48_271) % 2_147_483_647;
      return seed % limit;
    };
    for (let round = 0; round < 30; round += 1) {
      const numbers = [...new Set(Array.from({ length: 8 }, () => random(40)))];
      const people = numbers.map((number) => toPerson(name, number));
      if (random(2) === 0) {
        await platform.addPeople({ ...target, people });
        for (const number of numbers) expected.add(number);
      } else {
        await platform.removePeople({ ...target, people });
        for (const number of numbers) expected.delete(number);
      }
    }
    expect(expected.size).toBeGreaterThan(0);
    expect(listEmails(name)).toEqual(
      hashesOf([...expected].map((number) => toPerson(name, number))),
    );
  });

  test('takes a full batch, refuses a larger one and sends nothing for nobody', async () => {
    const { platform, target } = await openWithAudience(name);
    const { batchSize } = platform.limits;
    await platform.addPeople({ ...target, people: toPeople(name, batchSize) });
    expect(session.fake.listAudiences(name)[0]?.people).toHaveLength(batchSize);

    const sentCount = session.fake.requests.length;
    const tooMany = toPeople(name, batchSize + 1);
    await expect(platform.addPeople({ ...target, people: tooMany })).rejects.toThrow(RangeError);
    await expect(platform.removePeople({ ...target, people: [] })).resolves.toEqual({
      refusedMemberIds: [],
      requestId: undefined,
    });
    expect(session.fake.requests).toHaveLength(sentCount);
  });

  test('waits for a result, then gives the number of matches', async () => {
    const { platform, target } = await openWithAudience(name);
    const people = toPeople(name, 500);
    const { requestId } = await platform.addPeople({ ...target, people });
    const requestIds = requestId === undefined ? [] : [requestId];
    const read = () => platform.readResult({ ...target, requestIds, usableCount: 500 });
    await expect(read()).resolves.toEqual({ status: 'waiting' });

    session.fake.setMatchRate(0.8);
    const result = await read();
    expect(result).toEqual({ status: 'ready', matchedCount: 400, isExact: name === 'linkedin' });

    session.fake.setMatchRate(0.1);
    await expect(read()).resolves.toMatchObject({ status: 'too_small', matchedCount: 50 });
  });

  test('deletes an audience, also when it is already gone', async () => {
    const { platform, target } = await openWithAudience(name);
    await platform.deleteAudience(target);
    expect(session.fake.listAudiences(name)).toEqual([]);
    await expect(platform.deleteAudience(target)).resolves.toBeUndefined();
  });

  test('says when the audience was deleted by hand', async () => {
    const { platform, target } = await openWithAudience(name);
    session.fake.deleteAudience(name, target.audienceId);
    await expect(
      platform.addPeople({ ...target, people: toPeople(name, 1) }),
    ).rejects.toMatchObject({ kind: 'not_found' });
  });

  test('shows no detail of a person or token in an error', async () => {
    const { platform, target } = await openWithAudience(name);
    const people = toPeople(name, 2);
    session.fake.interrupt({
      platform: name,
      path: /\/users$|audienceMembers:ingest$/,
      answer: { status: 400, body: { message: `ada0@example.com ${target.accessToken}` } },
    });
    const error: unknown = await platform
      .addPeople({ ...target, people })
      .catch((reason: unknown) => reason);
    const text = `${String(error)} ${JSON.stringify(error)}`;
    for (const secret of ['ada0', target.accessToken, people[0]?.emailHash ?? 'missing']) {
      expect(text).not.toContain(secret);
    }
    expect(text).toContain(`${name} addPeople: refused (400)`);
  });
});

test('LinkedIn and Meta say when an ad still uses the audience', async () => {
  for (const name of ['linkedin', 'meta'] as const) {
    const { platform, target } = await openWithAudience(name);
    session.fake.setInUse(name, target.audienceId, true);
    await expect(platform.deleteAudience(target)).rejects.toMatchObject({ kind: 'in_use' });
  }
});

describe('accounts', () => {
  const euro = { currency: 'EUR' };

  test('of LinkedIn come with the reason they cannot be used, over many pages', async () => {
    const many = Array.from({ length: 40 }, (_, index) => ({
      ...euro,
      id: `${5000 + index}`,
      name: `Account ${index}`,
      state: index === 39 ? ('view_only' as const) : ('open' as const),
    }));
    session.fake.setAccounts('linkedin', [
      ...many,
      { ...euro, id: '1', name: 'Test', state: 'test' },
      { ...euro, id: '2', name: 'Closed', state: 'closed' },
    ]);
    const { accounts } = await open('linkedin');
    expect(accounts).toHaveLength(41);
    expect(accounts.filter(({ unusable }) => unusable !== undefined)).toEqual([
      { ...euro, id: '5039', name: 'Account 39', loginAccountId: undefined, unusable: 'view_only' },
      { ...euro, id: '1', name: 'Test', loginAccountId: undefined, unusable: 'test' },
    ]);
  });

  test('of Meta come with the reason they cannot be used, over many pages', async () => {
    const many = Array.from({ length: 30 }, (_, index) => ({
      ...euro,
      id: `${7000 + index}`,
      name: `Account ${index}`,
      state: 'open' as const,
    }));
    session.fake.setAccounts('meta', [
      ...many,
      { ...euro, id: '1', name: 'Closed', state: 'closed' },
      { ...euro, id: '2', name: 'Terms', state: 'terms_not_accepted' },
    ]);
    const { accounts, access, platform } = await open('meta');
    expect(accounts).toHaveLength(32);
    expect(accounts.slice(30).map(({ unusable }) => unusable)).toEqual([
      'closed',
      'terms_not_accepted',
    ]);
    await expect(
      platform.createAudience({ ...access, accountId: '2', reference, name: 'Buyers' }),
    ).rejects.toMatchObject({ kind: 'terms_not_accepted' });
  });

  test('of Google keep the manager they are reached through', async () => {
    session.fake.setAccounts('google_ads', [
      { ...euro, id: '100', name: 'Agency', state: 'manager' },
      { ...euro, id: '101', name: 'Client', state: 'open', managerId: '100' },
      { ...euro, id: '102', name: 'Test', state: 'test', managerId: '100' },
      { ...euro, id: '200', name: 'Closed', state: 'closed' },
    ]);
    const { accounts, access, platform } = await open('google_ads');
    expect(accounts).toEqual([
      { ...euro, id: '100', name: 'Agency', loginAccountId: undefined, unusable: 'manager' },
      { ...euro, id: '101', name: 'Client', loginAccountId: '100', unusable: undefined },
      { ...euro, id: '102', name: 'Test', loginAccountId: '100', unusable: 'test' },
    ]);
    const audienceId = await platform.createAudience({ ...access, reference, name: 'Buyers' });
    await platform.addPeople({ ...access, audienceId, people: toPeople('google_ads', 1) });
    expect(session.fake.requests.at(-1)?.body).toContain('"loginAccount"');
  });

  function failGoogleSignIn(path: RegExp, authenticationError: string) {
    const details = [{ errors: [{ errorCode: { authenticationError } }] }];
    session.fake.interrupt({
      platform: 'google_ads',
      path,
      answer: { status: 401, body: { error: { code: 401, status: 'UNAUTHENTICATED', details } } },
    });
  }

  test('of a Google person without Google Ads are none, and nobody is signed out', async () => {
    const { tokens } = await session.signIn('google_ads');
    failGoogleSignIn(/listAccessibleCustomers$/, 'NOT_ADS_USER');
    await expect(
      session.google_ads.listAccounts({ accessToken: tokens.accessToken, personId: '1' }),
    ).resolves.toEqual([]);
  });

  test('of Google leave out one that is not ready yet', async () => {
    session.fake.setAccounts('google_ads', [
      { ...euro, id: '300', name: 'Just made', state: 'open' },
      { ...euro, id: '301', name: 'Ready', state: 'open' },
    ]);
    const { tokens } = await session.signIn('google_ads');
    failGoogleSignIn(/customers\/300\/googleAds:search$/, 'CUSTOMER_NOT_FOUND');
    await expect(
      session.google_ads.listAccounts({ accessToken: tokens.accessToken, personId: '1' }),
    ).resolves.toMatchObject([{ id: '301' }]);
  });

  test('can be none', async () => {
    for (const name of names) {
      session.fake.setAccounts(name, []);
      const { tokens } = await session.signIn(name);
      await expect(
        session.platforms[name].listAccounts({ accessToken: tokens.accessToken, personId: '1' }),
      ).resolves.toEqual([]);
    }
  });
});
