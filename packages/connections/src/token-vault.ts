import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

export type SealedPlace = {
  workspaceId: string;
  recordId: string;
  column: string;
};

export type TokenVault = {
  seal: (value: string, place: SealedPlace) => string;
  open: (sealed: string, place: SealedPlace) => string | undefined;
  usesCurrentKey: (sealed: string) => boolean;
  currentKeyId: string;
};

const algorithm = 'aes-256-gcm';
const version = 'v1';
const keyBytes = 32;
const ivBytes = 12;
const tagBytes = 16;

function readKeyId(key: Uint8Array) {
  return createHash('sha256').update(key).digest('hex').slice(0, 8);
}

function describePlace({ workspaceId, recordId, column }: SealedPlace) {
  return Buffer.from(['swiftwing', workspaceId, recordId, column].join('|'), 'utf8');
}

function readParts(sealed: string) {
  const [name, keyId, iv, tag, ciphertext, ...rest] = sealed.split('.');
  if (name !== version || rest.length > 0) return undefined;
  if (!keyId || !iv || !tag || ciphertext === undefined) return undefined;
  return {
    keyId,
    iv: Buffer.from(iv, 'base64url'),
    tag: Buffer.from(tag, 'base64url'),
    ciphertext: Buffer.from(ciphertext, 'base64url'),
  };
}

export function createTokenVault({
  key,
  previousKey,
}: {
  key: Uint8Array;
  previousKey?: Uint8Array | undefined;
}): TokenVault {
  const keys = [key, ...(previousKey ? [previousKey] : [])];
  if (keys.some((candidate) => candidate.length !== keyBytes)) {
    throw new Error(`A connection key must have ${keyBytes} bytes`);
  }
  const currentKeyId = readKeyId(key);
  const keysById = new Map(keys.toReversed().map((candidate) => [readKeyId(candidate), candidate]));

  return {
    seal: (value, place) => {
      const iv = randomBytes(ivBytes);
      const cipher = createCipheriv(algorithm, key, iv, { authTagLength: tagBytes });
      cipher.setAAD(describePlace(place));
      const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
      const parts = [iv, cipher.getAuthTag(), ciphertext].map((part) => part.toString('base64url'));
      return [version, currentKeyId, ...parts].join('.');
    },
    open: (sealed, place) => {
      const parts = readParts(sealed);
      const openingKey = parts && keysById.get(parts.keyId);
      if (!parts || !openingKey) return undefined;
      try {
        const decipher = createDecipheriv(algorithm, openingKey, parts.iv, {
          authTagLength: tagBytes,
        });
        decipher.setAAD(describePlace(place));
        decipher.setAuthTag(parts.tag);
        return Buffer.concat([decipher.update(parts.ciphertext), decipher.final()]).toString(
          'utf8',
        );
      } catch {
        return undefined;
      }
    },
    usesCurrentKey: (sealed) => readParts(sealed)?.keyId === currentKeyId,
    currentKeyId,
  };
}
