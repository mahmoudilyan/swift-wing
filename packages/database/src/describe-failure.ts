import { hideRowValues } from './hide-row-values.ts';

const hiddenError = 'Postgres refused a query';

function hideAddresses(message: string) {
  return message
    .split(' ')
    .map((word) => (word.includes('@') ? '(address)' : word))
    .join(' ');
}

function describeHidden(hidden: ReturnType<typeof hideRowValues>) {
  const facts =
    typeof hidden === 'object' && hidden !== null
      ? Object.entries(hidden).flatMap(([name, value]) =>
          name !== 'message' && typeof value === 'string' ? [value] : [],
        )
      : [];
  return facts.length === 0 ? hiddenError : `${hiddenError} (${facts.join(', ')})`;
}

export function describeFailure(error: unknown): string {
  if (!(error instanceof Error)) {
    return hideAddresses(String(error));
  }
  const shown = hideRowValues(error);
  if (!(shown instanceof Error)) {
    return describeHidden(shown);
  }
  const message = hideAddresses(shown.message === '' ? shown.name : shown.message);
  if (!(shown.cause instanceof Error)) {
    return message;
  }
  const cause = describeFailure(shown.cause);
  return message.includes(cause) ? message : cause;
}
