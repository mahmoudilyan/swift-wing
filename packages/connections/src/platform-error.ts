export type AdPlatformName = 'linkedin' | 'meta' | 'google_ads';
export type DestinationName = 'hubspot' | 'slack';
export type PlatformName = AdPlatformName | DestinationName | 'calendly';

export type PlatformErrorKind =
  | 'signed_out'
  | 'no_permission'
  | 'terms_not_accepted'
  | 'account_closed'
  | 'too_many_audiences'
  | 'blocked'
  | 'in_use'
  | 'not_eligible'
  | 'refused'
  | 'not_found'
  | 'rate_limited'
  | 'temporary';

export type PlatformErrorDetails = {
  kind: PlatformErrorKind;
  platform: PlatformName;
  operation: string;
  httpStatus?: number | undefined;
  platformCode?: string | undefined;
  retryAfterMs?: number | undefined;
};

const safeCode = /^[\w.:/-]{1,80}$/;

export class PlatformError extends Error {
  override readonly name = 'PlatformError';
  readonly kind: PlatformErrorKind;
  readonly platform: PlatformName;
  readonly operation: string;
  readonly httpStatus: number | undefined;
  readonly platformCode: string | undefined;
  readonly retryAfterMs: number | undefined;

  constructor(details: PlatformErrorDetails) {
    const platformCode =
      details.platformCode !== undefined && safeCode.test(details.platformCode)
        ? details.platformCode
        : undefined;
    const facts = [details.httpStatus, platformCode].filter((fact) => fact !== undefined);
    super(
      `${details.platform} ${details.operation}: ${details.kind}${facts.length > 0 ? ` (${facts.join(', ')})` : ''}`,
    );
    this.kind = details.kind;
    this.platform = details.platform;
    this.operation = details.operation;
    this.httpStatus = details.httpStatus;
    this.platformCode = platformCode;
    this.retryAfterMs = details.retryAfterMs;
  }
}

export function isSignedOut(error: unknown): error is PlatformError {
  return error instanceof PlatformError && error.kind === 'signed_out';
}
