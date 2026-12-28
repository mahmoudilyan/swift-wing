import { isRouteErrorResponse, redirect } from 'react-router';

const refusals = [403, 404, 409, 503];

function readStatus(error: unknown) {
  if (isRouteErrorResponse(error)) {
    return error.status;
  }
  const isData = typeof error === 'object' && error !== null && 'init' in error;
  const init = isData ? error.init : null;
  return typeof init === 'object' && init !== null && 'status' in init ? init.status : null;
}

export async function loadOrLeave<Value>(address: string, load: () => Promise<Value>) {
  try {
    return await load();
  } catch (error) {
    const status = readStatus(error);
    if (typeof status === 'number' && refusals.includes(status)) {
      throw redirect(address);
    }
    throw error;
  }
}
