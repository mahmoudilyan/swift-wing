import { BillingError } from '@swift-wing/billing';
import { hideRowValues } from '@swift-wing/database';
import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';
import { HttpError } from './http-error.ts';
import type { ErrorDetails } from './http-error.ts';
import { UnreadableFileError } from './imports/read-csv.ts';

type Failure = BillingError | FastifyError | HttpError | UnreadableFileError | ZodError;

function describeError(error: Failure): { status: number; error: string } & ErrorDetails {
  if (error instanceof UnreadableFileError) {
    return { status: 422, error: error.message };
  }
  if (error instanceof ZodError) {
    return { status: 400, error: 'The request is not valid.' };
  }
  if (error instanceof BillingError) {
    return { status: error.statusCode, error: error.message, code: error.code };
  }
  if (error instanceof HttpError) {
    return { status: error.statusCode, error: error.message, ...error.details };
  }
  const status = error.statusCode ?? 500;
  if (error.code === 'FST_ERR_CTP_BODY_TOO_LARGE') {
    return { status, error: 'The request is too large. Choose fewer leads.' };
  }
  if (status === 413) {
    return { status, error: 'The file is larger than 25 MB. Split it into smaller files.' };
  }
  return status < 500
    ? { status, error: error.message }
    : { status, error: 'Something went wrong on our side. Try again.' };
}

export async function answerError(error: Failure, request: FastifyRequest, reply: FastifyReply) {
  const { status, ...answer } = describeError(error);
  if (status >= 500) {
    request.log.error({ err: hideRowValues(error) }, 'Request failed');
  }
  await reply.code(status).send(answer);
}
