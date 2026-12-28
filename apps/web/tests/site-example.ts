import type { InstallCheck, InstallProblem, Site } from '@swift-wing/shared';

export const siteExample: Site = {
  id: '0193b4c0-0000-7000-8000-000000000011',
  domain: 'kestrelrobotics.example',
  publicKey: 'sw_7f3c91e27f3c91e27f3c91e2',
  consent: 'always',
  readsForms: true,
  quietPaths: ['/careers', '/app'],
  officeAddresses: ['81.2.69.142'],
  createdAt: '2026-12-01T09:00:00.000Z',
  firstVisitAt: '2026-12-02T09:00:00.000Z',
  lastVisitAt: '2026-12-28T11:58:00.000Z',
  check: null,
  recentVisits: 1204,
  isFull: false,
  otherHosts: [],
  signals: [],
};

export const newSiteExample: Site = {
  ...siteExample,
  id: '0193b4c0-0000-7000-8000-000000000012',
  domain: 'docs.kestrelrobotics.example',
  publicKey: 'sw_8f3c91e27f3c91e27f3c91e2',
  createdAt: '2026-12-23T09:00:00.000Z',
  firstVisitAt: null,
  lastVisitAt: null,
  recentVisits: 0,
};

const steps = ['page', 'code', 'load', 'visit'] as const;

export function writeCheck(
  failedStep: (typeof steps)[number] | null,
  problem: InstallProblem | null = null,
): InstallCheck {
  const failedIndex = failedStep === null ? 3 : steps.indexOf(failedStep);
  return {
    checkedAt: '2026-12-28T11:59:40.000Z',
    host: problem === 'no_answer' ? null : 'www.kestrelrobotics.example',
    milliseconds: problem === 'no_answer' ? null : 412,
    steps: steps.map((step, index) => {
      if (index < failedIndex) {
        return { step, state: 'passed', problem: null };
      }
      if (index > failedIndex) {
        return { step, state: 'skipped', problem: null };
      }
      return failedStep === null
        ? { step, state: 'waiting', problem: 'no_visit' }
        : { step, state: 'failed', problem };
    }),
  };
}
