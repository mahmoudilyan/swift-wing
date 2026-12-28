import type { DigestState, OpenedStep } from '@swift-wing/database';

export type AutomationActivities = {
  dispatchOnce: () => Promise<{ isBusy: boolean }>;
  openEnrollmentStep: (enrollmentId: string) => Promise<OpenedStep>;
  sendStep: (stepResultId: string) => Promise<void>;
  failSend: (stepResultId: string) => Promise<void>;
  closeDigest: (digestId: string) => Promise<DigestState>;
  postDigest: (digestId: string) => Promise<void>;
  failDigest: (digestId: string) => Promise<void>;
};

export type AutomationTestActivities = {
  moveAutomationTest: (testId: string) => Promise<{ isOver: boolean }>;
  stopAutomationTest: (testId: string) => Promise<void>;
};
