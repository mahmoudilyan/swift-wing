import { isPlaceholderPhone, readPhone } from '@swift-wing/shared/phone';

export type PhoneNumber = { text: string; country: string | null };

export function readPhoneNumber(
  value: string,
  homeCountry?: string | null,
): PhoneNumber | undefined {
  const { e164 = null, country = null } = readPhone(value, homeCountry) ?? {};
  return e164 === null || isPlaceholderPhone(e164) ? undefined : { text: e164, country };
}
