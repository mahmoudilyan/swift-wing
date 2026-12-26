import { data, isRouteErrorResponse } from 'react-router';

export async function catchSendFailure<Answer>(send: () => Promise<Answer>) {
  try {
    return await send();
  } catch (error) {
    if (error instanceof Response || isRouteErrorResponse(error)) {
      throw error;
    }
    return data(
      {
        error:
          'We could not send this. Check your connection. If you changed the file, choose it again.',
      },
      { status: 503 },
    );
  }
}
