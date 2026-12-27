import { z } from 'zod';

const priceId = z.string().startsWith('price_');

const planSchema = z.object({
  key: z.string().regex(/^[a-z][a-z0-9-]{0,30}$/),
  name: z.string().min(1).max(40),
  monthlyCredits: z.number().int().min(1).max(100_000_000),
  priceId,
  creditPriceId: priceId,
  retired: z.boolean().default(false),
});

export type Plan = z.output<typeof planSchema>;

function isRepeated(values: readonly string[]) {
  return new Set(values).size < values.length;
}

export const plansSchema = z
  .object({
    plans: z.array(planSchema).min(1).max(12),
    creditPriceWithoutPlanId: priceId.nullable().default(null),
  })
  .superRefine(({ plans }, context) => {
    const problems: [boolean, string][] = [
      [isRepeated(plans.map(({ key }) => key)), 'Two plans have the same key'],
      [
        isRepeated(plans.flatMap((plan) => [plan.priceId, plan.creditPriceId])),
        'Two plans have the same price',
      ],
      [
        plans
          .filter(({ retired }) => !retired)
          .some(
            ({ monthlyCredits }, index, offered) =>
              index > 0 && monthlyCredits <= (offered[index - 1]?.monthlyCredits ?? 0),
          ),
        'Each plan needs more monthly credits than the one before it',
      ],
    ];
    for (const [isBroken, message] of problems) {
      if (isBroken) {
        context.addIssue({ code: 'custom', message, path: ['plans'] });
      }
    }
  });

export type Plans = z.output<typeof plansSchema>;

function parseJson(text: string, context: z.RefinementCtx<string>): unknown {
  try {
    return JSON.parse(text);
  } catch {
    context.addIssue({ code: 'custom', message: 'This is not valid JSON' });
    return z.NEVER;
  }
}

export const plansTextSchema = z.string().transform(parseJson).pipe(plansSchema);

export function findPlan({ plans }: Plans, key: string | null) {
  return plans.find((plan) => plan.key === key);
}

export function findPlanByPrice({ plans }: Plans, id: string) {
  return plans.find((plan) => plan.priceId === id);
}
