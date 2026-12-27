import { createHmac } from 'node:crypto';

export const metaApiVersion = 'v27.0';

export function createAppSecretProof({
  accessToken,
  appSecret,
}: {
  accessToken: string;
  appSecret: string;
}) {
  return createHmac('sha256', appSecret).update(accessToken).digest('hex');
}
