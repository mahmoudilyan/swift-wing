import type { Tokens } from './oauth-client.ts';

export function readScopes(scope: string | readonly string[] | undefined) {
  if (scope === undefined) return undefined;
  const list = typeof scope === 'string' ? scope.split(/(?:[\s,]|%20)+/) : scope;
  return list.filter((name) => name !== '');
}

export function addSeconds(now: Date, seconds: number | undefined) {
  return seconds === undefined ? undefined : new Date(now.getTime() + seconds * 1000);
}

export function toTokens({
  accessToken,
  refreshToken,
  expiresInSeconds,
  signInEndsInSeconds,
  scopes,
  now,
}: {
  accessToken: string;
  refreshToken: string | undefined;
  expiresInSeconds: number | undefined;
  signInEndsInSeconds: number | undefined;
  scopes: readonly string[];
  now: Date;
}): Tokens {
  return {
    accessToken,
    refreshToken,
    accessTokenExpiresAt: addSeconds(now, expiresInSeconds),
    signInEndsAt: addSeconds(now, signInEndsInSeconds),
    scopes,
  };
}
