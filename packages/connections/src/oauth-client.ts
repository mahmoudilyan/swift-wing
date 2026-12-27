export type Tokens = {
  accessToken: string;
  refreshToken: string | undefined;
  accessTokenExpiresAt: Date | undefined;
  signInEndsAt: Date | undefined;
  scopes: readonly string[];
};

export type SignedInPerson = { id: string; name: string | undefined };
export type ConnectedPlace = { id: string; name: string };

export type OAuthClient = {
  usesPkce: boolean;
  requiredScopes: readonly string[];
  refreshAheadMs: number;
  buildSignInUrl: (input: {
    state: string;
    redirectUrl: string;
    codeChallenge: string | undefined;
  }) => URL;
  exchangeCode: (input: {
    code: string;
    redirectUrl: string;
    codeVerifier: string | undefined;
  }) => Promise<Tokens>;
  refresh: (input: { refreshToken: string }) => Promise<Tokens>;
  readPerson: (input: { accessToken: string }) => Promise<SignedInPerson>;
  revoke: ((input: { tokens: Tokens; personId: string }) => Promise<void>) | undefined;
  revokeReaches: 'this_token' | 'same_person' | 'same_place';
};
