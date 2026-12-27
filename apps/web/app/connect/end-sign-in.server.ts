import { platformSchema } from '@swift-wing/shared';
import type { Platform } from '@swift-wing/shared';
import { createCookie, data, redirect } from 'react-router';
import { z } from 'zod';
import { appOrigin } from '../app-origin.server.ts';
import { findEndAddress } from './sign-in-end.ts';
import type { SignInEnd } from './sign-in-end.ts';

const signInMinutes = 10;
const windowSchema = z.literal('own');
const ownWindow = createCookie('swiftwing_connection_window', {
  httpOnly: true,
  maxAge: signInMinutes * 60,
  path: '/connect',
  sameSite: 'lax',
});

export const privateHeaders = {
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
} as const;

export function requirePlatformName(params: { platform?: string | undefined }): Platform {
  const { data: platform } = platformSchema.safeParse(params.platform);
  if (platform === undefined) {
    throw data(null, { status: 404 });
  }
  return platform;
}

async function rememberWindow(request: Request, isOwn: boolean) {
  const isSecure = (appOrigin ?? request.url).startsWith('https:');
  return isOwn
    ? ownWindow.serialize('own', { secure: isSecure })
    : ownWindow.serialize('', { maxAge: 0, secure: isSecure });
}

export async function leaveForPlatform(request: Request, address: string, isOwnWindow: boolean) {
  return redirect(address, {
    headers: { ...privateHeaders, 'set-cookie': await rememberWindow(request, isOwnWindow) },
  });
}

export async function isInOwnWindow(request: Request) {
  const value: unknown = await ownWindow.parse(request.headers.get('cookie'));
  return windowSchema.safeParse(value).success;
}

function findClosingAddress({ platform, ...end }: SignInEnd) {
  const known = Object.entries(end).flatMap(([name, value]) =>
    value === undefined ? [] : [[name, value]],
  );
  return `/connect/${platform}/done?${new URLSearchParams(known).toString()}`;
}

export async function endSignIn(request: Request, end: SignInEnd, isOwnWindow: boolean) {
  return redirect(isOwnWindow ? findClosingAddress(end) : findEndAddress(end), {
    headers: { ...privateHeaders, 'set-cookie': await rememberWindow(request, false) },
  });
}
