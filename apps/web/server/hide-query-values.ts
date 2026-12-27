import { createRequire } from 'node:module';
import { z } from 'zod';
import { readLoggedAddress } from './read-logged-address.ts';

type LoggedRequest = { originalUrl?: string; url?: string };
type RequestLog = {
  token: (name: string, read: (request: LoggedRequest) => string) => unknown;
};

const requireFromServer = createRequire(import.meta.resolve('@react-router/serve/package.json'));
const requestLog = z
  .custom<RequestLog>((value) => typeof value === 'function' && 'token' in value)
  .parse(requireFromServer('morgan'));

requestLog.token('url', ({ originalUrl, url }) => readLoggedAddress(originalUrl ?? url ?? ''));
