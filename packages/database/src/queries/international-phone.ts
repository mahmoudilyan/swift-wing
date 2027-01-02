import { findCountryCode } from '@swift-wing/shared';
import { readPhoneDetails } from '@swift-wing/shared/phone';

export function readInternationalPhone(value: string, country: string | null | undefined) {
  return readPhoneDetails(value, findCountryCode(country ?? '')).e164;
}
