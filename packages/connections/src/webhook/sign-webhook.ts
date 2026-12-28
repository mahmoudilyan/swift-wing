import { createHmac } from 'node:crypto';

export function createSigningSecret(signingKey: string, workspaceId: string): string {
  return `whsec_${createHmac('sha256', signingKey).update(workspaceId).digest('base64url')}`;
}

export function signWebhook({
  body,
  secret,
  timestamp,
}: {
  body: string;
  secret: string;
  timestamp: string;
}): string {
  return `sha256=${createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')}`;
}
