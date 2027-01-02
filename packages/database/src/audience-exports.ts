export { addAudienceMember, removeAudienceMember } from './queries/audience-additions.ts';
export type { AudienceAddition } from './queries/audience-additions.ts';
export {
  listSecrets,
  listWorkspaceConnections,
  listWorkspaceTargets,
  purgeAudiences,
  purgeAudienceSyncs,
  replaceSecret,
  secretKinds,
} from './queries/audience-cleanup.ts';
export type { SecretKind, StoredSecret } from './queries/audience-cleanup.ts';
export { readAudienceLeads } from './queries/audience-leads.ts';
export type { AudienceLead, AudienceLeadsRequest } from './queries/audience-leads.ts';
export {
  forgetFirstTries,
  hasMembersToAdd,
  keepMembers,
  listMembersToRemove,
  listSentMembers,
  listStayingMembers,
  planMembers,
  saveAddedMembers,
  saveRemovedMembers,
  startAddingMembers,
  startPlan,
} from './queries/audience-members.ts';
export type {
  AddedMember,
  BatchMember,
  KeptMember,
  PlannedMember,
} from './queries/audience-members.ts';
export {
  isResting,
  mayAdd,
  mayPlan,
  mayRemove,
  readConfirmed,
  readPermissionMark,
} from './queries/audience-permissions.ts';
export { saveRemovalPlan, startRemovalPlan } from './queries/audience-removals.ts';
export { failRemovals, finishRemovals } from './queries/finish-removals.ts';
export {
  endRunningSync,
  listRequestIds,
  markTargetGone,
  refuseAudience,
  repairAudience,
  saveAudienceAnswer,
  saveRemoveFailure,
} from './queries/audience-results.ts';
export type { AudienceAnswer } from './queries/audience-results.ts';
export {
  listClosingConnections,
  listOpenTargets,
  listRemovedTargets,
  listWaitingTargets,
  requestChangedLists,
  requestDailyChecks,
  requestRemovals,
} from './queries/audience-schedule.ts';
export type { AudienceClock } from './queries/audience-schedule.ts';
export {
  beginSync,
  failSync,
  finishSync,
  forgetExternalAudience,
  readClock,
  readOptOutMark,
  readTarget,
  saveExternalAudience,
  savePlan,
  startMaking,
} from './queries/audience-syncs.ts';
export type { FinishedPlan, SyncStart, TargetRecord } from './queries/audience-syncs.ts';
export {
  listAudiencePlatforms,
  listNewestTicks,
  readGivenTicksOf,
} from './queries/audience-ticks.ts';
export type { NewestTick, UnconfirmedPlatform } from './queries/audience-ticks.ts';
export type { SyncFailure, SyncKind } from './queries/audience-targets.ts';
export {
  findAudience,
  findAudienceState,
  hasAudience,
  listAudienceLists,
  listAudienceNames,
  listAudiences,
  listAudienceSyncs,
  sumMatches,
} from './queries/audience-view.ts';
export type { AudiencePage, ShownAudience, ShownTarget } from './queries/audience-view.ts';
export { countLeavingOn } from './queries/leaving-people.ts';
export {
  changeAudience,
  createAudience,
  deleteAudience,
  pauseAudience,
  repeatRemovals,
  requestAudienceSync,
  resumeAudience,
} from './queries/audiences.ts';
export type { ChangedAudience, CreatedAudience, NewAudience } from './queries/audiences.ts';
