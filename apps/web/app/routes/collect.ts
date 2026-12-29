import { collectPath, maximumCollectBytes, visitorAddressesHeader } from '@swift-wing/shared';
import { forwardToApi } from '../call-api.server.ts';
import { readLimitedBytes } from '../site-script/read-limited-bytes.server.ts';
import type { Route } from './+types/collect';

const longestHeader = 2000;
const forwarded = ['origin', 'user-agent'];
const addressHeaders = ['x-real-ip', 'x-forwarded-for'];

function answer() {
  return new Response(null, {
    status: 204,
    headers: { 'access-control-allow-origin': '*', 'cache-control': 'no-store' },
  });
}

function pickHeaders({ headers }: Request) {
  const read = (name: string) => (headers.get(name) ?? '').slice(0, longestHeader);
  const picked = new Headers({
    'content-type': 'text/plain',
    [visitorAddressesHeader]: addressHeaders
      .map((name) => (headers.get(name) ?? '').slice(-longestHeader))
      .filter(Boolean)
      .join(','),
  });
  for (const name of forwarded.filter((name) => headers.has(name))) {
    picked.set(name, read(name));
  }
  return picked;
}

export const loader = answer;

export async function action({ request }: Route.ActionArgs) {
  try {
    const body = await readLimitedBytes(request, maximumCollectBytes);
    if (request.method === 'POST' && body !== undefined) {
      await forwardToApi(collectPath, { method: 'POST', body, headers: pickHeaders(request) });
    }
  } catch (error) {
    console.error('A website visit did not reach the API', error);
  }
  return answer();
}
