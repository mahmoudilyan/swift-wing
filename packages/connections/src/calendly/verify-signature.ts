import { createHmac, timingSafeEqual } from 'node:crypto';

const oldestMs = 5 * 60_000;

function readParts(header: string) {
  const parts = header.split(',').map((part) => {
    const [name = '', value = ''] = part.trim().split('=', 2);
    return [name, value] as const;
  });
  return new Map(parts);
}

export function signCalendlyMessage(
  { body, sentAt }: { body: Uint8Array; sentAt: number },
  signingKey: string,
) {
  return createHmac('sha256', signingKey)
    .update(`${String(sentAt)}.`)
    .update(body)
    .digest();
}

export function isCalendlySignature({
  header,
  body,
  signingKey,
  now,
}: {
  header: string;
  body: Uint8Array;
  signingKey: string;
  now: Date;
}): boolean {
  const parts = readParts(header);
  const time = parts.get('t') ?? '';
  const given = parts.get('v1') ?? '';
  if (!/^\d{1,12}$/.test(time) || !/^[0-9a-f]{64}$/i.test(given)) return false;
  const sentAt = Number(time);
  const expected = signCalendlyMessage({ body, sentAt }, signingKey);
  const isSigned = timingSafeEqual(expected, Buffer.from(given, 'hex'));
  return isSigned && Math.abs(now.getTime() - sentAt * 1000) <= oldestMs;
}
