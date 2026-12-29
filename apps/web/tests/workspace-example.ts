import type { WorkspaceSummary } from '@swift-wing/shared';

export const exampleWorkspace: WorkspaceSummary = {
  id: '0193b4c0-0000-7000-8000-000000000001',
  name: 'Kestrel Robotics',
  plan: null,
  credits: {
    monthly: 10_000,
    total: 10_000,
    left: 4347,
    used: 5653,
    next: 10_000,
    renewsOn: '2027-01-01',
  },
  isAdmin: true,
  hasActiveRun: false,
  canBuyCredits: false,
  buyingBlock: 'not_set_up',
  accountProblem: null,
};
