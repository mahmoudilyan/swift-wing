import {
  collectPath,
  healthPath,
  maximumFileSize,
  readyPath,
  siteScriptPath,
} from '@swift-wing/shared';
import { data } from 'react-router';
import type { MiddlewareFunction } from 'react-router';
import { appOrigin } from './app-origin.server.ts';

type Limits = { appOrigin: string | null };

const readingMethods = ['GET', 'HEAD', 'OPTIONS'];
const largestForm = 5 * 1024 * 1024;
const largestImport = maximumFileSize + 1024 * 1024;
const openPaths = [collectPath, healthPath, readyPath, siteScriptPath];
const importPath = /^\/lists\/(?:[^/]+\/)?import$/;

export function isOutsideSessions(pathname: string) {
  return pathname.startsWith('/webhooks/') || openPaths.includes(pathname);
}

function findHost(address: string) {
  return URL.parse(address)?.host;
}

export function isFromThisSite({ headers, url }: Request, { appOrigin }: Limits) {
  const site = headers.get('sec-fetch-site');
  if (site !== null) {
    return site === 'same-origin' || site === 'none';
  }
  const origin = headers.get('origin');
  return origin === null || origin === appOrigin || findHost(origin) === findHost(url);
}

export function findBodyProblem({ headers }: Request, pathname: string) {
  const length = headers.get('content-length');
  if (length === null) {
    return headers.has('transfer-encoding')
      ? { status: 411, error: 'The size of the request is missing.' }
      : undefined;
  }
  const largest = importPath.test(pathname) ? largestImport : largestForm;
  return Number(length) > largest ? { status: 413, error: 'The request is too large.' } : undefined;
}

export const guardRequest: MiddlewareFunction<Response> = ({ request, url }) => {
  if (readingMethods.includes(request.method) || isOutsideSessions(url.pathname)) {
    return;
  }
  if (!isFromThisSite(request, { appOrigin })) {
    throw data({ error: 'This request came from another website.' }, { status: 403 });
  }
  const problem = findBodyProblem(request, url.pathname);
  if (problem !== undefined) {
    throw data({ error: problem.error }, { status: problem.status });
  }
};
