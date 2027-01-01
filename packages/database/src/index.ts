export { createDatabase } from './create-database.ts';
export type { Database, Transaction } from './create-database.ts';
export { describeFailure } from './describe-failure.ts';
export { hideRowValues } from './hide-row-values.ts';
export { migrateDatabase } from './migrate-database.ts';
export { pingDatabase } from './ping-database.ts';
export {
  editCell,
  listAttempts,
  listEnrichedCells,
  saveAttemptOutcome,
  saveCellResult,
} from './queries/cells.ts';
export type {
  Attempt,
  AttemptKey,
  AttemptOutcome,
  CellResult,
  EnrichedCell,
  Lookup,
} from './queries/cells.ts';
export {
  addUsage,
  findCredits,
  findUsage,
  fitsAllowance,
  listCredits,
  lockCredits,
  releaseSearchCredits,
  reserveSearchCredits,
  settleSearchCredits,
  spendSignalCredits,
  workspaceAllowance,
} from './queries/credits.ts';
export type { CreditMonth, Credits } from './queries/credits.ts';
export {
  blockConnection,
  claimTokenRefresh,
  countAudiencesOn,
  countWorkflowsUsing,
  findAccountProblem,
  findAccounts,
  findDestination,
  findLastDisconnect,
  findLiveConnection,
  isGrantShared,
  listConnectedAccounts,
  listEndedConnections,
  markSignedOut,
  readConnection,
  saveConnection,
  saveConnectionTokens,
} from './queries/connections.ts';
export { startClosing, wipeConnection } from './queries/connection-closing.ts';
export type {
  Account,
  ConnectionRecord,
  ConnectionStatus,
  NewConnection,
  SavedConnection,
  SealedTokens,
  TokenFacts,
  WorkflowResource,
} from './queries/connections.ts';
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
  listMembersToRemove,
  planMembers,
  planOptOuts,
  saveAddedMembers,
  saveRemovedMembers,
  startAddingMembers,
} from './queries/audience-members.ts';
export type { BatchMember, PlannedMember } from './queries/audience-members.ts';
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
  requestOptOuts,
} from './queries/audience-schedule.ts';
export type { AudienceClock } from './queries/audience-schedule.ts';
export {
  beginSync,
  failSync,
  finishSync,
  forgetExternalAudience,
  markOptOutsRead,
  mayReachPlatform,
  readClock,
  readOptOutMark,
  readTarget,
  saveExternalAudience,
  savePlan,
  startMaking,
} from './queries/audience-syncs.ts';
export type { FinishedPlan, SyncStart, TargetRecord } from './queries/audience-syncs.ts';
export type { SyncFailure, SyncKind } from './queries/audience-targets.ts';
export {
  findAudience,
  findAudienceState,
  findEmailColumn,
  listAudienceLists,
  listAudienceNames,
  listAudiences,
  listAudienceSyncs,
  sumMatches,
} from './queries/audience-view.ts';
export type { AudiencePage, ShownAudience, ShownTarget } from './queries/audience-view.ts';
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
export { claimDataSource, readDataSource, reportDataSourceProblem } from './queries/data-source.ts';
export type { DataSourceClaim, DataSourceProblem } from './queries/data-source.ts';
export {
  addLeadsToDoNotContact,
  addRunLeadToDoNotContact,
  addToDoNotContact,
  countDoNotContact,
  isDoNotContact,
  listDoNotContactEmails,
} from './queries/do-not-contact.ts';
export { cancelListBuild, findListBuild } from './queries/build-status.ts';
export { recordEvents } from './queries/events.ts';
export type { EventCause, NewEvent } from './queries/events.ts';
export type { ImportRejection, ImportRow } from './queries/choose-import-rows.ts';
export {
  findImportResult,
  findLeftOutRows,
  forgetLeftOutRows,
  importLeads,
} from './queries/imports.ts';
export type { ImportTarget, LeadImport, LeadImportResult } from './queries/imports.ts';
export {
  hasLeadChanges,
  indexLeadChanges,
  indexWorkspaceChanges,
} from './queries/index-changes.ts';
export { countLeadPeople, previewLeads } from './queries/lead-preview.ts';
export { ensureFieldColumns, listColumns } from './queries/list-columns.ts';
export type { ListColumn } from './queries/list-columns.ts';
export { createLeadList } from './queries/live-lists.ts';
export type { LeadListResult, NewLeadList } from './queries/live-lists.ts';
export {
  createEmptyList,
  deleteList,
  findBuilderFacts,
  findList,
  findListProgress,
  listLists,
  renameList,
} from './queries/lists.ts';
export type { ListState, ListSummary } from './queries/lists.ts';
export { findListUses } from './queries/list-uses.ts';
export {
  listIntegrationActivity,
  listIntegrationSites,
  listIntegrationUses,
} from './queries/integrations.ts';
export {
  listRunningBuilds,
  readListBuild,
  savePeoplePage,
  stopListBuild,
} from './queries/list-builds.ts';
export type { Build, BuildStatus, PeoplePageResult } from './queries/list-builds.ts';
export type { CompanySource, PendingCompany } from './schema/list-build.ts';
export type { JobCheckProgress } from './schema/signal-schedule.ts';
export { recoverLookup, releaseLookup, reserveLookup, settleLookup } from './queries/lookups.ts';
export type {
  LookupAnswer,
  LookupReference,
  LookupRequest,
  LookupSettlement,
  Reservation,
} from './queries/lookups.ts';
export {
  countWorkspaceContents,
  deleteWorkspace,
  findDeletion,
  listPurgeableWorkspaces,
  purgeWorkspaceRecord,
  purgeWorkspaceSheets,
  restoreWorkspace,
  startWorkspacePurge,
} from './queries/deletion.ts';
export type { PurgeableWorkspace, RestoreResult } from './queries/deletion.ts';
export {
  closeOldNotices,
  finishNotice,
  listLowCredits,
  listNoticeReaders,
  listOpenNotices,
  markEmailSent,
  recordNotice,
} from './queries/notices.ts';
export type { NewNotice, NoticeKind, OpenNotice } from './queries/notices.ts';
export {
  createBillingAccount,
  findBillingAccount,
  findMonthPlan,
  findPayment,
  findWorkspaceByCustomer,
  listAccountsToSync,
  listPayments,
  postponeSync,
  reversePayment,
  savePayments,
} from './queries/payments.ts';
export type { AccountState, BillingAccount, NewPayment, Payment } from './queries/payments.ts';
export {
  failPeopleSearch,
  findPeopleSearch,
  finishPeopleSearch,
  purgePeopleSearches,
  readPeopleSearch,
  savePeopleCount,
  savePeopleSearch,
} from './queries/people-searches.ts';
export { saveToolCompanies } from './queries/tool-builds.ts';
export {
  closeToolSearch,
  findKnownTools,
  findToolCompanyCount,
  mayAskAboutTools,
  openToolSearch,
  purgeToolSearches,
  readToolSearch,
  saveToolCompanyCount,
} from './queries/tool-searches.ts';
export type { ToolAttempt, ToolCompanyCount } from './queries/tool-searches.ts';
export { emptyDeletedValues, purgeLists, purgePeople } from './queries/purge-lists.ts';
export { findRun, findWaterfall, listRunCells } from './queries/runs.ts';
export type {
  CellStatus,
  Run,
  RunCell,
  RunPrice,
  WaterfallInput,
  WaterfallStep,
  WaterfallVersion,
} from './queries/runs.ts';
export { changeRunStatus } from './queries/run-status.ts';
export type { PauseReason, RunStatus, RunStatusChange } from './queries/run-status.ts';
export {
  claimSignIn,
  createSignIn,
  endSignIn,
  findSignIn,
  listExpiredSignIns,
  offerAccounts,
  purgeSignIns,
} from './queries/sign-ins.ts';
export type { NewSignIn, SignIn, SignInClaim, SignInOwner } from './queries/sign-ins.ts';
export { findSettings, saveSettings } from './queries/settings.ts';
export {
  claimOpenStripeEvents,
  deleteFinishedStripeEvents,
  finishStripeEvent,
  recordStripeEvent,
} from './queries/stripe-events.ts';
export type { StripeEvent } from './queries/stripe-events.ts';
export { createSheet, purgeSheet } from './queries/sheets.ts';
export { findNextSource, hasMorePages, readSearchBudgetMicros } from './queries/company-pages.ts';
export {
  leaveOutCompanies,
  saveCheckedCompanies,
  saveFoundCompanies,
} from './queries/company-builds.ts';
export type { CheckedCompanies, CompanyResult, FoundCompanies } from './queries/company-builds.ts';
export { findKnownSiteCheck, keepSiteCheck } from './queries/known-site-checks.ts';
export { createSitePace, purgeSiteNetworks } from './queries/site-pace.ts';
export type { SitePaceOptions } from './queries/site-pace.ts';
export {
  failCompanyPreview,
  findOpenPreview,
  purgeCompanySearches,
  readCompanyPreview,
  saveCompanyCount,
  saveCompanySearch,
  sumSearchCosts,
} from './queries/company-searches.ts';
export type { CompanyCount, SavedCompanySearch } from './queries/company-searches.ts';
export { startListBuild } from './queries/start-list-build.ts';
export type {
  CompanyBuild,
  NewListBuild,
  PeopleBuild,
  StartBuildResult,
} from './queries/start-list-build.ts';
export { startRun } from './queries/start-run.ts';
export type { StartRunInput, StartRunResult } from './queries/start-run.ts';
export { usageMonth } from './queries/usage.ts';
export {
  ensureWorkspace,
  findWorkspaceName,
  findWorkspaceState,
  findWorkspaceSummary,
  setMonthlyAllowance,
} from './queries/workspaces.ts';
export { deleteColumn, renameColumn } from './queries/change-column.ts';
export type { DeleteColumnResult } from './queries/change-column.ts';
export {
  ensureEnrichmentColumn,
  listNeededInputs,
  saveWaterfallVersion,
} from './queries/enrichment-columns.ts';
export type { EnsuredColumn, NewEnrichmentColumn } from './queries/enrichment-columns.ts';
export { findLead } from './queries/lead-detail.ts';
export { listLiveColumns } from './queries/lead-filters.ts';
export type { LiveColumn, SheetReference } from './queries/lead-filters.ts';
export { findListHead, findListKind } from './queries/list-head.ts';
export {
  deleteLeads,
  listLeads,
  listLeadsById,
  listSelectedLeads,
  streamLeads,
} from './queries/list-rows.ts';
export {
  findLookup,
  listLookups,
  listUnansweredRows,
  maximumSends,
  recordRecoverySend,
  recordRefusedSend,
  recordSend,
} from './queries/lookup-sends.ts';
export type { SavedLookup, SendPermission, SendState } from './queries/lookup-sends.ts';
export { endSheetRuns, raiseRunLimit, retryFailedCells } from './queries/run-control.ts';
export type { RetryRequest, RetryResult } from './queries/run-control.ts';
export {
  beginRun,
  findLookupInput,
  findRowAttempts,
  findRowInputs,
  readRun,
  requeueRow,
  saveRowInput,
  skipEndpoint,
} from './queries/run-engine.ts';
export type { LookupInput } from './queries/run-engine.ts';
export {
  estimateRun,
  findDefaultLimits,
  findEnrichedOutput,
  listRunnableRows,
  mostForOneLead,
  mostWithoutAnswer,
  startColumnRun,
} from './queries/run-estimate.ts';
export type { RunScope, StartColumnRunResult } from './queries/run-estimate.ts';
export {
  listRunsToSignal,
  resumeRunsWithCredits,
  sumLookupCosts,
} from './queries/run-maintenance.ts';
export {
  holdBackRow,
  isRunWaitingForAnswer,
  resumeServicePausedRuns,
  retryServicePausedRuns,
} from './queries/run-retries.ts';
export { countRunLeads, findRunSummary, listRunBarRuns, listRuns } from './queries/run-progress.ts';
export type { RunReference } from './queries/run-reference.ts';
export { takeRows } from './queries/take-rows.ts';
export type { TakenRow, TakenRows } from './queries/take-rows.ts';
export {
  countOnTheirWay,
  createWorkflow,
  deleteWorkflow,
  findWorkflow,
  renameWorkflow,
  saveWorkflow,
  switchWorkflow,
} from './queries/automations.ts';
export type {
  FoundWorkflow,
  NewWorkflow,
  SaveWorkflow,
  SaveWorkflowResult,
  SwitchWorkflowResult,
} from './queries/automations.ts';
export type { WorkflowReference } from './queries/automation-versions.ts';
export {
  activateEnrollments,
  deliverNextEvent,
  startByHand,
  startNextSchedule,
  wakeOverdue,
} from './queries/automation-enrollments.ts';
export type { DeliveredEvent, StartByHandResult } from './queries/automation-enrollments.ts';
export { openStep } from './queries/automation-steps.ts';
export type { OpenedStep, StepOptions, Verdict } from './queries/automation-steps.ts';
export { readWorkflowLeads } from './queries/automation-leads.ts';
export type { WorkflowLead, WorkflowLeads } from './queries/automation-leads.ts';
export { closeDigest, listOverdueDigests } from './queries/automation-digests.ts';
export type { DigestState } from './queries/automation-digests.ts';
export { claimSend, failStep, saveSend } from './queries/automation-sends.ts';
export type { ClaimedStep, SendAnswer, SendOptions } from './queries/automation-sends.ts';
export { saveHubspotAnswer } from './queries/automation-questions.ts';
export type { HubspotAsk } from './queries/automation-questions.ts';
export { claimDigest, failDigest, saveDigest } from './queries/automation-digest-posts.ts';
export type { ClaimedDigest } from './queries/automation-digest-posts.ts';
export {
  hasOpenLookups,
  listLookupGroups,
  resumeBlockedWorkflowRuns,
  startLookupRun,
  wakeSettledLookups,
} from './queries/automation-lookups.ts';
export type { LookupGroup, StartedLookups } from './queries/automation-lookups.ts';
export { addLeadToList, removeLeadFromList } from './queries/move-lead.ts';
export type { AddLeadResult, LeadMove, RemoveLeadResult } from './queries/move-lead.ts';
export { listWorkflows, findWorkflowStatistics } from './queries/automation-statistics.ts';
export { findStepFailures, sendStepAgain } from './queries/automation-failures.ts';
export type { SendAgainResult } from './queries/automation-failures.ts';
export {
  listHandWorkflows,
  listLeadOptions,
  readWorkflowContext,
  readWorkflowOptions,
} from './queries/automation-context.ts';
export type { ContextRequest, WorkflowSettings } from './queries/automation-context.ts';
export {
  createWorkflowTest,
  findWorkflowTest,
  moveWorkflowTest,
  stopOldWorkflowTests,
  stopWorkflowTest,
} from './queries/automation-tests.ts';
export type {
  NewWorkflowTest,
  NewWorkflowTestResult,
  TestMove,
} from './queries/automation-tests.ts';
export {
  purgeDeletedWorkflows,
  purgeEvents,
  purgeWorkflows,
  purgeWorkflowTests,
} from './queries/automation-purge.ts';
export type { TestAnswer } from './queries/automation-rehearsal.ts';
export {
  countUnnamedVisits,
  listNamedEvents,
  takeFinishedVisits,
} from './queries/finished-visits.ts';
export type { FinishedVisit, SiteEvent } from './queries/finished-visits.ts';
export { countMessage, countOtherHost, findCollectingSite } from './queries/collecting.ts';
export type { CollectingSite } from './queries/collecting.ts';
export { storeVisit } from './queries/store-visit.ts';
export type { NewVisit, StoredVisit } from './queries/store-visit.ts';
export { purgeCollectCounters, purgeSites, purgeVisits } from './queries/purge-visits.ts';
export {
  changeSite,
  createSite,
  deleteSite,
  listSites,
  saveInstallCheck,
} from './queries/sites.ts';
export type { CreatedSite } from './queries/sites.ts';
export {
  answerWaitingHits,
  listWaitingHits,
  listWaitingWorkspaces,
} from './queries/waiting-hits.ts';
export type { AnsweredHits, HitAnswer, WaitingHit } from './queries/waiting-hits.ts';
export { findHubspotReader, mayReadCompanies } from './queries/hubspot-account.ts';
export type { HubspotReader } from './queries/hubspot-account.ts';
export { lockSignalsInOrder, recordHit } from './queries/signal-hits.ts';
export type { NewHit, RecordedHit } from './queries/signal-hits.ts';
export {
  claimSignalChecks,
  finishSignalCheck,
  releaseSignalChecks,
  saveSignalCheckProgress,
} from './queries/signal-schedule.ts';
export type { SignalCheckClaim } from './queries/signal-schedule.ts';
export {
  purgeSourceCalls,
  reserveSourceCall,
  settleSourceCall,
  sumSourceCosts,
} from './queries/source-budget.ts';
export type { ReservedCall, SourceCall } from './queries/source-budget.ts';
export { listCheckableSignals } from './queries/signal-money.ts';
export type { CheckableSignal } from './queries/signal-money.ts';
export {
  findSubscription,
  listDueSubscriptions,
  listMissedSubscriptions,
  readSubscription,
  replaceSubscription,
  saveSubscription,
} from './queries/calendly-subscriptions.ts';
export type {
  CalendlySubscription,
  DueSubscription,
  SubscriptionChange,
} from './queries/calendly-subscriptions.ts';
export { purgeMeetingMessages, storeMeetings } from './queries/calendly-messages.ts';
export type { NewMeeting } from './queries/calendly-messages.ts';
export { recordMeetingHits } from './queries/meeting-hits.ts';
export type { MeetingHits } from './queries/meeting-hits.ts';
export { listWatchedCompanies, readSignalRoom } from './queries/watched-companies.ts';
export type { SignalRoom } from './queries/watched-companies.ts';
export {
  claimCareersPages,
  noteSourceKnows,
  purgeCareersPages,
  releaseCareersPage,
  saveCareersLook,
  seedCareersPages,
} from './queries/careers-pages.ts';
export type { CareersClaim } from './queries/careers-pages.ts';
export { deliverNextCareersPost } from './queries/careers-hits.ts';
export type { DeliveredPost } from './queries/careers-hits.ts';
export {
  claimFundingCompanies,
  purgeFunding,
  releaseFundingCompany,
  saveFundingNews,
  seedFundingCompanies,
} from './queries/funding-companies.ts';
export type { FundingClaim, StoryArticle } from './queries/funding-companies.ts';
export {
  claimFundingStories,
  releaseFundingStory,
  saveStoryAnswer,
} from './queries/funding-stories.ts';
export type { StoryClaim } from './queries/funding-stories.ts';
export { deliverNextRound } from './queries/funding-hits.ts';
export type { DeliveredRound } from './queries/funding-hits.ts';
export { listWatchingSignals } from './queries/watching-signals.ts';
export { recordVisitHits } from './queries/visit-hits.ts';
export type { VisitHits } from './queries/visit-hits.ts';
export {
  claimSiteChecks,
  postponeSiteCheck,
  purgeSiteChecks,
  releaseSiteChecks,
  saveSiteCheck,
  seedSiteChecks,
} from './queries/technology-checks.ts';
export type { CheckClaim, DomainCheck } from './queries/technology-checks.ts';
export { deliverNextChange } from './queries/technology-hits.ts';
export type { DeliveredChange } from './queries/technology-hits.ts';
export { purgeSignals } from './queries/purge-signals.ts';
export {
  changeTrackedSignal,
  createTrackedSignal,
  deleteTrackedSignal,
  switchTrackedSignal,
} from './queries/tracked-signals.ts';
export type {
  ChangedSignal,
  CreatedSignal,
  SignalReference,
  SwitchedSignal,
} from './queries/tracked-signals.ts';
export { listLatestSignals, markSignalsSeen, readSignalFeed } from './queries/signal-feed.ts';
export type { LatestSignal } from './queries/signal-feed.ts';
export { findSignalHit } from './queries/signal-detail.ts';
export { markHitWrong } from './queries/wrong-hits.ts';
export { listTrackedSignals, readSignalOptions } from './queries/signal-list.ts';
export { previewSignal } from './queries/signal-preview.ts';
export type { PreviewedSignal } from './queries/signal-preview.ts';
