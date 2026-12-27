import type { Billing } from '@swift-wing/shared';
import { createContext, useContext } from 'react';
import { Outlet } from 'react-router';

const BillingContext = createContext<Billing | null>(null);

export function BillingOutlet({ billing }: { billing: Billing }) {
  return (
    <BillingContext value={billing}>
      <Outlet />
    </BillingContext>
  );
}

export function useBilling() {
  const billing = useContext(BillingContext);
  if (billing === null) {
    throw new Error('Billing is known only on the plan page');
  }
  return billing;
}
