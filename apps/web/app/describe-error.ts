import { isRouteErrorResponse } from 'react-router';

export function describeError(error: unknown) {
  return isRouteErrorResponse(error) && error.status === 404
    ? {
        isMissing: true,
        title: 'Page not found',
        text: 'This page does not exist, or it belongs to another workspace.',
      }
    : {
        isMissing: false,
        title: 'Something went wrong',
        text: 'We could not load this page. Try again in a moment.',
      };
}
