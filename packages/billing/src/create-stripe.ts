import Stripe from 'stripe';
import { BillingError } from './billing-error.ts';

export type StripeServer = { host: string; port: number; protocol: 'http' | 'https' };

export function createStripe(secretKey: string, server?: StripeServer) {
  return new Stripe(secretKey, {
    maxNetworkRetries: 2,
    telemetry: false,
    timeout: 20_000,
    ...server,
  });
}

export async function reachStripe<Answer>(ask: () => Promise<Answer>): Promise<Answer> {
  try {
    return await ask();
  } catch (error) {
    if (error instanceof Stripe.errors.StripeError) {
      const isStillRunning = error.code === 'idempotency_key_in_use';
      throw new BillingError(isStillRunning ? 'payment_uncertain' : 'billing_unreachable', error);
    }
    throw error;
  }
}

export type StripeFailure = {
  code: string | undefined;
  kind: 'declined' | 'refused' | 'uncertain';
};

export function readStripeError(error: unknown): StripeFailure | undefined {
  if (!(error instanceof Stripe.errors.StripeError)) {
    return undefined;
  }
  if (error instanceof Stripe.errors.StripeCardError) {
    return { code: error.code, kind: 'declined' };
  }
  const isUncertain =
    error instanceof Stripe.errors.StripeConnectionError ||
    error instanceof Stripe.errors.StripeAPIError;
  return { code: error.code, kind: isUncertain ? 'uncertain' : 'refused' };
}

export function isRefusedByStripe(error: unknown): boolean {
  return (
    error instanceof Stripe.errors.StripeCardError ||
    error instanceof Stripe.errors.StripeInvalidRequestError
  );
}

export function readId(value: string | { id: string } | null | undefined) {
  return typeof value === 'string' ? value : (value?.id ?? null);
}

export function isWrongSignature(error: unknown): boolean {
  return error instanceof Stripe.errors.StripeSignatureVerificationError;
}
