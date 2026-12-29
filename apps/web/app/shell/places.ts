import type { IconName } from '@swift-wing/ui';

type Place = { name: string; tabName: string; icon: IconName; to: string };

export const mainPlaces: readonly Place[] = [
  { name: 'Lists', tabName: 'Lists', icon: 'lists', to: '/lists' },
  { name: 'Signals', tabName: 'Signals', icon: 'signals', to: '/signals' },
  { name: 'Workflows', tabName: 'Workflows', icon: 'workflow', to: '/workflows' },
  { name: 'Ads', tabName: 'Ads', icon: 'ads', to: '/ads' },
  { name: 'Run history', tabName: 'Runs', icon: 'history', to: '/runs' },
];

export function isAtPlace(pathname: string, address: string) {
  return pathname === address || pathname.startsWith(`${address}/`);
}
