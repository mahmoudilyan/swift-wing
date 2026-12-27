import { forwardToApi } from '../call-api.server.ts';
import type { Route } from './+types/stripe-webhook';

function refuseMethod() {
  return new Response(null, { status: 405, headers: { allow: 'POST' } });
}

export function loader() {
  return refuseMethod();
}

export async function action({ request }: Route.ActionArgs) {
  if (request.method !== 'POST') {
    return refuseMethod();
  }
  const init: RequestInit & { duplex: 'half' } = {
    method: 'POST',
    body: request.body,
    duplex: 'half',
    headers: {
      'content-type': request.headers.get('content-type') ?? 'application/json',
      'stripe-signature': request.headers.get('stripe-signature') ?? '',
    },
  };
  try {
    const answer = await forwardToApi('/webhooks/stripe', init);
    return new Response(await answer.text(), {
      status: answer.status,
      headers: { 'content-type': answer.headers.get('content-type') ?? 'application/json' },
    });
  } catch (error) {
    console.error(error);
    return Response.json({ error: 'The API could not be reached' }, { status: 502 });
  }
}
