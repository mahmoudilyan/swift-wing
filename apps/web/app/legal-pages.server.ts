import { parseEnvironment } from '@swift-wing/shared';
import { z } from 'zod';

const { PRIVACY_URL, TERMS_URL } = parseEnvironment(
  z.object({ PRIVACY_URL: z.url().optional(), TERMS_URL: z.url().optional() }),
  process.env,
);

export function findLegalPages() {
  return PRIVACY_URL === undefined || TERMS_URL === undefined
    ? null
    : { privacyUrl: PRIVACY_URL, termsUrl: TERMS_URL };
}
