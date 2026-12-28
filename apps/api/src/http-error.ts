import type { WorkflowProblem } from '@swift-wing/shared';

export type ErrorDetails = {
  code?: string;
  count?: number;
  field?: string;
  problems?: readonly WorkflowProblem[];
  returnTo?: string;
  ruleId?: string | null;
};

export class HttpError extends Error {
  readonly statusCode: number;
  readonly details: ErrorDetails;

  constructor(statusCode: number, message: string, details: ErrorDetails = {}) {
    super(message);
    this.statusCode = statusCode;
    this.details = details;
  }
}
