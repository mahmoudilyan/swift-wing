import { calendlySignatureHeader, maximumCalendlyBytes } from '@swift-wing/shared';
import { forwardToApi } from '../call-api.server.ts';
import { readLimitedBytes } from '../site-script/read-limited-bytes.server.ts';
import type { Route } from './+types/calendly-webhook';

function refuseMethod() {
  return new Response(null, { status: 405, headers: { allow: 'POST' } });
}

export function loader() {
  return refuseMethod();
}

export async function action({
  params: { subscriptionId },
  request,
}: Pick<Route.ActionArgs, 'params' | 'request'>) {
  if (request.method !== 'POST') {
    return refuseMethod();
  }
  const body = await readLimitedBytes(request, maximumCalendlyBytes);
  if (body === undefined) {
    return new Response(null, { status: 413 });
  }
  try {
    const { status } = await forwardToApi(
      `/webhooks/calendly/${encodeURIComponent(subscriptionId)}`,
      {
        method: 'POST',
        body,
        headers: {
          'content-type': 'application/json',
          [calendlySignatureHeader]: request.headers.get(calendlySignatureHeader) ?? '',
        },
      },
    );
    return new Response(null, { status });
  } catch (error) {
    console.error('A message from Calendly did not reach the API', error);
    return new Response(null, { status: 502 });
  }
}
