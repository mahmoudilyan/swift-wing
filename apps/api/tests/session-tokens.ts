import { generateKeyPairSync, sign } from 'node:crypto';

const sessionTokenCategory = 'cl_B7d4PD111AAA';
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
export const { privateKey: unknownPrivateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
});

export const clerk = {
  jwtKey: publicKey.export({ format: 'pem', type: 'spki' }).toString(),
  publishableKey: `pk_test_${Buffer.from('clerk.example.com$').toString('base64')}`,
  secretKey: 'sk_test_example',
};

type TokenOptions = {
  key?: typeof privateKey;
  lifetime?: number;
  organizationId?: string;
};

function encode(value: object) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

export function createToken({
  key = privateKey,
  lifetime = 60,
  organizationId,
}: TokenOptions = {}) {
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
    v: 2,
    ...(organizationId === undefined ? {} : { o: { id: organizationId, rol: 'admin' } }),
  });
  const signature = sign('sha256', Buffer.from(`${header}.${payload}`), key).toString('base64url');
  return `${header}.${payload}.${signature}`;
}
