import { data, isRouteErrorResponse } from 'react-router';
import { renewSession } from './renew-session.ts';

export async function catchSendFailure<Answer>(failure: string, send: () => Promise<Answer>) {
  try {
    await renewSession();
    return await send();
  } catch (error) {
    if (error instanceof Response || isRouteErrorResponse(error)) {
      throw error;
    }
    return data({ error: failure }, { status: 503 });
  }
}
