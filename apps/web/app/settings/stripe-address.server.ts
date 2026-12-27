import { isStripeAddress } from '@swift-wing/shared';
import { redirect } from 'react-router';

export function goToStripe(address: string) {
  if (!isStripeAddress(address)) {
    throw new Error('The payment provider answered with an address that is not its own');
  }
  return redirect(address);
}
