import { PlatformError } from './platform-error.ts';
import type { PlatformErrorKind } from './platform-error.ts';

function ignoreKind(kind: PlatformErrorKind) {
  return async (call: Promise<unknown>) => {
    try {
      await call;
    } catch (error) {
      if (!(error instanceof PlatformError) || error.kind !== kind) throw error;
    }
  };
}

export const ignoreMissing = ignoreKind('not_found');
export const ignoreSignedOut = ignoreKind('signed_out');
