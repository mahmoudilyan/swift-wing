import { z } from 'zod';

const storageKey = 'swiftwing.tested-lead';

const testedLeadSchema = z.object({ sheetId: z.string(), rowId: z.string(), label: z.string() });

export type TestedLead = z.output<typeof testedLeadSchema>;

export function readTestedLead(): TestedLead | undefined {
  try {
    const text = window.sessionStorage.getItem(storageKey) ?? 'null';
    return testedLeadSchema.safeParse(JSON.parse(text)).data;
  } catch {
    return undefined;
  }
}

export function keepTestedLead(lead: TestedLead) {
  try {
    window.sessionStorage.setItem(storageKey, JSON.stringify(lead));
  } catch {
    return;
  }
}
