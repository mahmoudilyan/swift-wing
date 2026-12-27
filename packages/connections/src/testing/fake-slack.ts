import { z } from 'zod';
import { readPage } from './fake-ad-context.ts';
import { readForm, readJsonBody } from './fake-http.ts';
import type { FakeAnswer, FakeRequest, FakeRoute } from './fake-http.ts';
import type { FakeSignIns } from './fake-sign-ins.ts';

export type FakeChannel = {
  id: string;
  name: string;
  isPrivate: boolean;
  isArchived?: boolean;
};

export type FakeMessage = { channelId: string; text: string };

const messageSchema = z.object({ channel: z.string(), text: z.string() });

function answerOk(body: Readonly<Record<string, unknown>> = {}): FakeAnswer {
  return { status: 200, body: { ok: true, ...body } };
}

function fail(error: string): FakeAnswer {
  return { status: 200, body: { ok: false, error } };
}

export function createFakeSlack({
  signIns,
  channels,
  messages,
}: {
  signIns: FakeSignIns;
  channels: { list: readonly FakeChannel[] };
  messages: FakeMessage[];
}): readonly FakeRoute[] {
  const tokenErrors = {
    unknown: 'invalid_auth',
    revoked: 'token_revoked',
    expired: 'token_expired',
  };

  function answerIfSignedIn(answer: FakeRoute['answer']): FakeRoute['answer'] {
    return (request, ...parts) => {
      if (request.accessToken === undefined) return fail('not_authed');
      const { status } = signIns.readAccessToken(request.accessToken);
      return status === 'valid' ? answer(request, ...parts) : fail(tokenErrors[status]);
    };
  }

  function giveTokens(request: FakeRequest): FakeAnswer {
    const form = readForm(request);
    if (!signIns.hasAppKeys(form)) return fail('bad_client_secret');
    const isRefresh = form.get('grant_type') === 'refresh_token';
    const grant = isRefresh ? undefined : signIns.exchangeCode(form);
    const tokens = isRefresh
      ? signIns.refresh(form.get('refresh_token'))
      : grant && signIns.issue(grant);
    if (!tokens) return fail(isRefresh ? 'invalid_refresh_token' : 'invalid_code');
    return answerOk({
      access_token: tokens.accessToken,
      refresh_token: tokens.refreshToken,
      expires_in: tokens.accessTokenSeconds,
      token_type: 'bot',
      scope: tokens.grant.scopes.join(','),
      team: tokens.grant.place,
      authed_user: { id: tokens.grant.person.id },
    });
  }

  function postMessage(request: FakeRequest): FakeAnswer {
    const message = readJsonBody(request, messageSchema);
    if (!message?.text) return fail('no_text');
    const channel = channels.list.find(({ id }) => id === message.channel);
    if (!channel) return fail('channel_not_found');
    if (channel.isArchived) return fail('is_archived');
    messages.push({ channelId: channel.id, text: message.text });
    return answerOk({ channel: channel.id, ts: `1503435956.${String(messages.length)}` });
  }

  return [
    { method: 'GET', path: /^\/oauth\/v2\/authorize$/, answer: signIns.openSignInPage },
    { method: 'POST', path: /^\/api\/oauth\.v2\.access$/, answer: giveTokens },
    {
      method: 'POST',
      path: /^\/api\/auth\.test$/,
      answer: answerIfSignedIn(({ accessToken }) => {
        const grant = signIns.readAccessToken(accessToken).grant;
        return answerOk({
          team_id: grant?.place.id,
          team: grant?.place.name,
          user_id: grant?.person.id,
          user: grant?.person.name,
        });
      }),
    },
    {
      method: 'POST',
      path: /^\/api\/auth\.revoke$/,
      answer: answerIfSignedIn(({ accessToken }) => {
        const placeId = signIns.readAccessToken(accessToken).grant?.place.id;
        signIns.revoke(({ place }) => place.id === placeId);
        return answerOk({ revoked: true });
      }),
    },
    {
      method: 'GET',
      path: /^\/api\/conversations\.list$/,
      answer: answerIfSignedIn(({ query }) => {
        const shown = channels.list.filter(
          ({ isArchived }) => !isArchived || query.get('exclude_archived') !== 'true',
        );
        const { page, next } = readPage(
          shown,
          Number(query.get('cursor') ?? 0),
          Number(query.get('limit') ?? 100),
        );
        return answerOk({
          channels: page.map(({ id, name, isPrivate }) => ({ id, name, is_private: isPrivate })),
          response_metadata: { next_cursor: next ?? '' },
        });
      }),
    },
    { method: 'POST', path: /^\/api\/chat\.postMessage$/, answer: answerIfSignedIn(postMessage) },
  ];
}
