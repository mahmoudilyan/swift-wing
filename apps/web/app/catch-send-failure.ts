import { data, isRouteErrorResponse } from 'react-router';

export async function catchSendFailure<Answer>(failure: string, send: () => Promise<Answer>) {
  try {
    return await send();
  } catch (error) {
    if (error instanceof Response || isRouteErrorResponse(error)) {
      throw error;
    }
    return data({ error: failure }, { status: 503 });
  }
}
