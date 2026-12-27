import { hideRowValues } from '@swift-wing/database';
import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';
import { HttpError } from './http-error.ts';
import { UnreadableFileError } from './imports/read-csv.ts';

function describeError(error: FastifyError | HttpError | UnreadableFileError | ZodError) {
  if (error instanceof HttpError) {
    return { status: error.statusCode, message: error.message };
  }
  if (error instanceof UnreadableFileError) {
    return { status: 422, message: error.message };
  }
  if (error instanceof ZodError) {
    return { status: 400, message: 'The request is not valid.' };
  }
  const status = 'statusCode' in error ? (error.statusCode ?? 500) : 500;
  if ('code' in error && error.code === 'FST_ERR_CTP_BODY_TOO_LARGE') {
    return { status, message: 'The request is too large. Choose fewer leads.' };
  }
  if (status === 413) {
    return { status, message: 'The file is larger than 25 MB. Split it into smaller files.' };
  }
  return status < 500
    ? { status, message: error.message }
    : { status, message: 'Something went wrong on our side. Try again.' };
}

export async function answerError(
  error: FastifyError | HttpError | UnreadableFileError | ZodError,
  request: FastifyRequest,
  reply: FastifyReply,
) {
  const { status, message } = describeError(error);
  if (status >= 500) {
    request.log.error({ err: hideRowValues(error) }, 'Request failed');
  }
  const details = error instanceof HttpError ? error.details : {};
  await reply.code(status).send({ error: message, ...details });
}
