export type ErrorDetails = { code?: string; count?: number; ruleId?: string | null };

export class HttpError extends Error {
  readonly statusCode: number;
  readonly details: ErrorDetails;

  constructor(statusCode: number, message: string, details: ErrorDetails = {}) {
    super(message);
    this.statusCode = statusCode;
    this.details = details;
  }
}
