export type Log = (
  level: 'info' | 'warn' | 'error',
  message: string,
  details?: Record<string, unknown>,
) => void;

export function describeFailure(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
