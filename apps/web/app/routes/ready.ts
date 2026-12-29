import { readyPath } from '@swift-wing/shared';
import { forwardToApi } from '../call-api.server.ts';

const limitMs = 5000;

async function isApiReady() {
  try {
    const answer = await forwardToApi(readyPath, { signal: AbortSignal.timeout(limitMs) });
    await answer.body?.cancel();
    return answer.ok;
  } catch (error) {
    console.error('The API could not be reached', error);
    return false;
  }
}

export async function loader() {
  return (await isApiReady())
    ? Response.json({ status: 'ok' })
    : Response.json({ status: 'unavailable' }, { status: 503 });
}
