import { z } from 'zod';

const sentAudienceSchema = z
  .string()
  .transform((text, context): unknown => {
    try {
      return JSON.parse(text);
    } catch {
      context.addIssue({ code: 'custom', message: 'This is not JSON' });
      return z.NEVER;
    }
  })
  .pipe(z.record(z.string(), z.unknown()));

export function readSentAudience(form: FormData) {
  return sentAudienceSchema.safeParse(form.get('audience')).data ?? {};
}
