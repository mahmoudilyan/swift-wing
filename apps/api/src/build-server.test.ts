import { generateKeyPairSync, sign } from 'node:crypto';
import { afterAll, expect, test } from 'vitest';
import { buildServer } from './build-server.ts';

const sessionTokenCategory = 'cl_B7d4PD111AAA';
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const { privateKey: unknownPrivateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });

const server = buildServer({
  clerk: {
    jwtKey: publicKey.export({ format: 'pem', type: 'spki' }).toString(),
    publishableKey: `pk_test_${Buffer.from('clerk.example.com$').toString('base64')}`,
    secretKey: 'sk_test_example',
  },
});

afterAll(async () => {
  await server.close();
});

function encode(value: object) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function createToken({ key = privateKey, lifetime = 60 } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const header = encode({
    alg: 'RS256',
    cat: sessionTokenCategory,
    kid: 'ins_example',
    typ: 'JWT',
  });
  const payload = encode({
    exp: now + lifetime,
    iat: now - 120,
    iss: 'https://clerk.example.com',
    nbf: now - 120,
    sid: 'sess_example',
    sub: 'user_example',
  });
  const signature = sign('sha256', Buffer.from(`${header}.${payload}`), key).toString('base64url');
  return `${header}.${payload}.${signature}`;
}

function getCurrentUser(token?: string) {
  return server.inject({
    method: 'GET',
    url: '/me',
    headers: token === undefined ? {} : { authorization: `Bearer ${token}` },
  });
}

test('reports that it is healthy without a session', async () => {
  const response = await server.inject({ method: 'GET', url: '/health' });

  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({ status: 'ok' });
});

test('identifies the user of a valid session', async () => {
  const response = await getCurrentUser(createToken());

  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({ userId: 'user_example' });
});

test.each([
  ['is missing', undefined],
  ['is malformed', 'not-a-token'],
  ['has expired', createToken({ lifetime: -60 })],
  ['has an unknown signature', createToken({ key: unknownPrivateKey })],
])('rejects a session that %s', async (_reason, token) => {
  const response = await getCurrentUser(token);

  expect(response.statusCode).toBe(401);
  expect(response.json()).toEqual({ error: 'Unauthenticated' });
});
