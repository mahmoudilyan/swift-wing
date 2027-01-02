import { findCountryCode } from '@swift-wing/shared';
import { readPhoneDetails } from '@swift-wing/shared/phone';
import type { PhoneDetails } from '@swift-wing/shared/phone';

export type PhoneReader = ReturnType<typeof createPhoneReader>;

export function createPhoneReader() {
  const known = new Map<string, PhoneDetails>();
  return ({ country, phone }: { country: string | null; phone: string | null }) => {
    if (phone === null) {
      return null;
    }
    const home = findCountryCode(country ?? '');
    const key = `${home ?? ''} ${phone}`;
    const details = known.get(key) ?? readPhoneDetails(phone, home);
    known.set(key, details);
    return details;
  };
}
