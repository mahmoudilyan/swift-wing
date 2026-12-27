import type { MiddlewareFunction } from 'react-router';
import { appOrigin } from './app-origin.server.ts';

export function describeProtection(origin: string | null) {
  return {
    'content-security-policy': "base-uri 'self'; frame-ancestors 'none'; object-src 'none'",
    'referrer-policy': 'strict-origin-when-cross-origin',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    ...(origin?.startsWith('https:') === true
      ? { 'strict-transport-security': 'max-age=31536000' }
      : {}),
  };
}

const protection = Object.entries(describeProtection(appOrigin));

export const protectAnswer: MiddlewareFunction<Response> = async (_args, next) => {
  const answer = await next();
  for (const [name, value] of protection) {
    if (!answer.headers.has(name)) {
      answer.headers.set(name, value);
    }
  }
  return answer;
};
