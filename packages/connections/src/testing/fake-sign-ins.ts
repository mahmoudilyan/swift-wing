import { createHash, randomUUID } from 'node:crypto';
import type { PlatformName } from '../platform-error.ts';
import { redirectTo } from './fake-http.ts';
import type { FakeAnswer, FakeRequest } from './fake-http.ts';

type FakePerson = { id: string; name: string; email: string };
type FakePlace = { id: string; name: string };

export type FakeSignIn = {
  person: FakePerson;
  place: FakePlace;
  outcome: 'approved' | 'cancelled';
  withheldScopes: readonly string[];
};

export type FakeTokenRules = {
  accessTokenSeconds: number | undefined;
  refreshTokenSeconds: number | undefined;
  hasRefreshToken: boolean;
  isRefreshTokenSingleUse: boolean;
};

export type FakeAppKeys = { clientId: string; clientSecret: string };

export type FakeGrant = {
  id: string;
  person: FakePerson;
  place: FakePlace;
  scopes: readonly string[];
  usesConfiguration: boolean;
  isRevoked: boolean;
  refreshToken: string | undefined;
  refreshTokenEndsAt: number | undefined;
};

export type FakeIssuedTokens = {
  grant: FakeGrant;
  accessToken: string;
  accessTokenSeconds: number | undefined;
  refreshToken: string | undefined;
  refreshTokenSeconds: number | undefined;
};

type IssuedCode = {
  grant: FakeGrant;
  redirectUrl: string;
  codeChallenge: string | undefined;
  endsAt: number;
};

type IssuedAccessToken = { grant: FakeGrant; endsAt: number | undefined };

const codeSeconds = 10 * 60;

export type FakeSignIns = ReturnType<typeof createFakeSignIns>;

export function createFakeSignIns({
  platform,
  keys,
  signIn,
  rules,
  now,
}: {
  platform: PlatformName;
  keys: FakeAppKeys;
  signIn: FakeSignIn;
  rules: FakeTokenRules;
  now: () => Date;
}) {
  const codes = new Map<string, IssuedCode>();
  const accessTokens = new Map<string, IssuedAccessToken>();
  const grants: FakeGrant[] = [];
  const secrets: string[] = [];

  function createSecret(kind: 'access' | 'code' | 'refresh') {
    const secret = `${platform}-${kind}-${randomUUID()}`;
    secrets.push(secret);
    return secret;
  }

  function after(seconds: number | undefined) {
    return seconds === undefined ? undefined : now().getTime() + seconds * 1000;
  }

  function hasEnded(endsAt: number | undefined) {
    return endsAt !== undefined && endsAt <= now().getTime();
  }

  function issueFor(grant: FakeGrant, seconds: number | undefined): FakeIssuedTokens {
    const accessToken = createSecret('access');
    accessTokens.set(accessToken, { grant, endsAt: after(seconds) });
    const secondsLeft =
      grant.refreshTokenEndsAt === undefined
        ? undefined
        : Math.floor((grant.refreshTokenEndsAt - now().getTime()) / 1000);
    return {
      grant,
      accessToken,
      accessTokenSeconds: seconds,
      refreshToken: grant.refreshToken,
      refreshTokenSeconds: secondsLeft,
    };
  }

  function hasAppKeys(form: URLSearchParams) {
    return (
      form.get('client_id') === keys.clientId && form.get('client_secret') === keys.clientSecret
    );
  }

  function matchesChallenge(codeChallenge: string | undefined, codeVerifier: string | null) {
    if (codeChallenge === undefined) return codeVerifier === null;
    return (
      codeVerifier !== null &&
      createHash('sha256').update(codeVerifier).digest('base64url') === codeChallenge
    );
  }

  function createGrant(query: URLSearchParams): FakeGrant {
    const usesConfiguration = query.has('config_id');
    const requested = usesConfiguration
      ? ['ads_management']
      : [query.get('scope') ?? '', query.get('optional_scope') ?? '']
          .flatMap((names) => names.split(/[\s,]+/))
          .filter(Boolean);
    return {
      id: randomUUID(),
      person: signIn.person,
      place: signIn.place,
      scopes: requested.filter((scope) => !signIn.withheldScopes.includes(scope)),
      usesConfiguration,
      isRevoked: false,
      refreshToken: rules.hasRefreshToken ? createSecret('refresh') : undefined,
      refreshTokenEndsAt: rules.hasRefreshToken ? after(rules.refreshTokenSeconds) : undefined,
    };
  }

  return {
    keys,
    secrets,
    hasAppKeys,
    issue: (grant: FakeGrant, seconds = rules.accessTokenSeconds) => issueFor(grant, seconds),
    issueWithoutEnd: (grant: FakeGrant) => issueFor(grant, undefined),
    grants,

    openSignInPage: ({ query }: FakeRequest): FakeAnswer => {
      const redirectUrl = query.get('redirect_uri');
      if (query.get('client_id') !== keys.clientId || !redirectUrl) return { status: 400 };
      const target = new URL(redirectUrl);
      target.searchParams.set('state', query.get('state') ?? '');
      if (signIn.outcome === 'cancelled') {
        const isLinkedin = platform === 'linkedin';
        target.searchParams.set('error', isLinkedin ? 'user_cancelled_authorize' : 'access_denied');
        return redirectTo(target.href);
      }
      const grant = createGrant(query);
      grants.push(grant);
      const code = createSecret('code');
      codes.set(code, {
        grant,
        redirectUrl,
        codeChallenge: query.get('code_challenge') ?? undefined,
        endsAt: now().getTime() + codeSeconds * 1000,
      });
      target.searchParams.set('code', code);
      return redirectTo(target.href);
    },

    exchangeCode: (form: URLSearchParams) => {
      const code = form.get('code') ?? '';
      const issued = codes.get(code);
      codes.delete(code);
      const isUsable =
        issued !== undefined &&
        !hasEnded(issued.endsAt) &&
        issued.redirectUrl === form.get('redirect_uri') &&
        matchesChallenge(issued.codeChallenge, form.get('code_verifier'));
      return isUsable ? issued.grant : undefined;
    },

    refresh: (refreshToken: string | null) => {
      const grant = grants.find(
        (candidate) =>
          candidate.refreshToken === refreshToken &&
          !candidate.isRevoked &&
          !hasEnded(candidate.refreshTokenEndsAt),
      );
      if (!grant || refreshToken === null) return undefined;
      if (rules.isRefreshTokenSingleUse) grant.refreshToken = createSecret('refresh');
      return issueFor(grant, rules.accessTokenSeconds);
    },

    readAccessToken: (accessToken: string | null | undefined) => {
      const issued = accessTokens.get(accessToken ?? '');
      if (!issued) return { status: 'unknown' as const, grant: undefined };
      if (issued.grant.isRevoked) return { status: 'revoked' as const, grant: undefined };
      if (hasEnded(issued.endsAt)) return { status: 'expired' as const, grant: undefined };
      return { status: 'valid' as const, grant: issued.grant, endsAt: issued.endsAt };
    },

    findGrant: (token: string | null) =>
      grants.find(({ refreshToken }) => refreshToken === token) ??
      accessTokens.get(token ?? '')?.grant,

    revoke: (isRevoked: (grant: FakeGrant) => boolean) => {
      for (const grant of grants.filter(isRevoked)) grant.isRevoked = true;
    },

    endAccessTokens: () => {
      for (const issued of accessTokens.values()) issued.endsAt = now().getTime();
    },
  };
}
