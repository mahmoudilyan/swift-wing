import { z } from 'zod';

export const billingIntentSchema = z.enum(['cancel', 'card', 'keep', 'open-invoice']);

export type BillingIntent = z.output<typeof billingIntentSchema>;
