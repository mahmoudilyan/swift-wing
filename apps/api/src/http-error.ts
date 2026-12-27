export class HttpError extends Error {
  readonly code: string | undefined;
  readonly statusCode: number;

  constructor(statusCode: number, message: string, code?: string) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
  }
}
