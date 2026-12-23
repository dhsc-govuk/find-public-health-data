import type { Readable } from 'node:stream';
import type { IndicatorListScope } from '@fphd/auth/permissions';

import type { Database } from '@fphd/db';
import type { Actor } from '@fphd/db/audit-log';
import type { IndicatorStepResult } from '@fphd/internal-workflow';

import { type CiMethodRow, getCiMethodById, listCiMethods } from './ci-method-repository.ts';
import type {
  IndicatorSort,
  IndicatorTaskKey,
  ReviewerOption,
  TagOptions,
  UpdateDecisionBody,
  ValueTypeAndUnitOptions,
} from './contract.ts';
import { type DataProviderRow, listDataProviders } from './data-provider-repository.ts';
import type { DataTablePage } from './data-table/data-table-check-contract.ts';
import {
  type ConfirmDataTableResult,
  confirmDataTable,
  type DataTablePageRequest,
  type DraftDataTableRow,
  type FindDraftDataTableResult,
  findDraftDataTable,
  readDataTablePage,
} from './data-table/data-table-check-repository.ts';
import type {
  DataTableColumnValues,
  DataTableValuesQuery,
} from './data-table/data-table-filter-contract.ts';
import {
  type FilterableDataTable,
  listDataTableValues,
} from './data-table/data-table-filter-repository.ts';
import type {
  DataTableReferenceList,
  DataTableReferenceRows,
} from './data-table/data-table-reference-contract.ts';
import {
  analyzeObservations,
  type DataUpload,
  type ProcessDataUploadResult,
  processDataUpload,
} from './data-table/data-upload-load-repository.ts';
import {
  findUploadDraftVersion,
  getLatestDataUpload,
  type LatestDataUploadRow,
  listDataTableReferenceData,
  type UploadDraftRow,
} from './data-table/data-upload-repository.ts';
import type { EditPrecondition } from './edit-version.ts';
import { type DiscardDraftResult, discardDraft } from './indicator-discard-repository.ts';
import {
  type CreateIndicatorDraftResult,
  createIndicatorDraft,
  getIndicatorDraftState,
  getIndicatorNotesForReviewers,
  getPublishedAnswers,
  type IndicatorDraft,
  type IndicatorDraftAttributes,
  type IndicatorDraftStateRow,
  type IndicatorNotesForReviewersRow,
  type NewIndicatorDraftAttributes,
  type UpdateIndicatorDraftResult,
  updateIndicatorDraft,
} from './indicator-draft-repository.ts';
import { findIndicatorHistory, type IndicatorHistoryRow } from './indicator-history-repository.ts';
import {
  findIndicatorAccess,
  getIndicatorById,
  type IndicatorAccessRow,
  type IndicatorAdminDetailRow,
  type IndicatorAdminListRow,
  type IndicatorAdminRows,
  type IndicatorsUnderReviewRows,
  type IndicatorsUnderReviewSorts,
  listIndicatorsPage,
  listIndicatorsScheduled,
  listIndicatorsToReview,
  listIndicatorsUnderReview,
  listUpdatesAwaitingDecision,
} from './indicator-list-repository.ts';
import type { InternalPreviewRepository } from './indicator-preview.ts';
import { createPreviewRepositories, findPreviewVersion } from './indicator-preview-repository.ts';
import {
  type CreateDraftFromPublishedResult,
  createDraftFromPublished,
} from './indicator-publish-repository.ts';
import {
  type PublicationSchedule,
  schedulePublication,
} from './indicator-scheduling-repository.ts';
import type { IndicatorDraftLists } from './indicator-version-lists-repository.ts';
import {
  assignReviewers,
  type ReviewerAssignment,
  submitIndicator,
  withdrawSubmission,
} from './indicator-workflow-repository.ts';
import {
  type RespondToReviewResult,
  type ReviewResponse,
  respondToReview,
} from './review-response-repository.ts';
import {
  type AddReviewerNoteResult,
  addReviewerNote,
  type ListedReviewerNoteRow,
  listReviewerNotes,
  type ReviewerNoteRow,
  type UpdateReviewerNoteResult,
  updateReviewerNote,
} from './reviewer-note-repository.ts';
import { listReviewerOptions } from './reviewer-repository.ts';
import {
  getRevisionRound,
  type RevisionReply,
  type RevisionRoundRow,
  type SaveRevisionResponseResult,
  saveRevisionResponse,
} from './revision-response-repository.ts';
import {
  type CreateSubtopicResult,
  createSubtopic,
  type DeleteSubtopicResult,
  deleteSubtopic,
  listSubtopics,
  type SubtopicRow,
  type SubtopicUpdate,
  type UpdateSubtopicResult,
  updateSubtopic,
} from './subtopic-repository.ts';
import { listTagOptions } from './tag-repository.ts';
import type { TopicContentField } from './topic-content-contract.ts';
import {
  getTopicContent,
  type TopicContentRow,
  type UpdateTopicContentResult,
  updateTopicContent,
} from './topic-content-repository.ts';
import {
  type HighlightIndicatorResult,
  listTaggableIndicators,
  listTopicIndicators,
  setIndicatorHighlighted,
  type TagIndicatorsResult,
  type TopicIndicatorRow,
  type TopicIndicatorTag,
  type TopicTaggedIndicatorRow,
  tagIndicators,
  type UntagIndicatorResult,
  untagIndicator,
} from './topic-membership-repository.ts';
import {
  type ChangeTopicStatusResult,
  type CreateTopicResult,
  changeTopicStatus,
  createTopic,
  getTopicById,
  listTopicsWithEditor,
  type TopicRow,
  type TopicStatusChange,
  type TopicUpdate,
  type TopicWithEditor,
  type UpdateTopicResult,
  updateTopic,
} from './topic-repository.ts';
import { type DecideUpdateResult, decideUpdate } from './update-decision-repository.ts';
import {
  findTeamNames,
  findUserContext,
  findUserIds,
  recordSignIn,
  type SignIn,
  type UserContext,
} from './user-repository.ts';
import { listValueTypeAndUnitOptions } from './value-type-and-unit-repository.ts';

/** The topic admin's reads, with who last changed each topic, and the writes only `internal_api` makes. */
export interface InternalTopicRepository {
  list(): Promise<TopicWithEditor[]>;
  findById(id: string): Promise<TopicWithEditor | undefined>;
  create(values: TopicUpdate, actor: Actor): Promise<CreateTopicResult>;
  /** Saves the topic, unless it has changed since the form was shown. */
  update(
    id: string,
    values: TopicUpdate,
    actor: Actor,
    precondition: EditPrecondition<TopicRow>,
  ): Promise<UpdateTopicResult>;
  /** Publishes, retires or unretires the topic. See `changeTopicStatus`. */
  changeStatus(
    id: string,
    change: TopicStatusChange,
    actor: Actor,
  ): Promise<ChangeTopicStatusResult>;
  /** The topic's sub-topics, ordered by name. */
  listSubtopics(topicId: string): Promise<SubtopicRow[]>;
  createSubtopic(
    topicId: string,
    values: SubtopicUpdate,
    actor: Actor,
  ): Promise<CreateSubtopicResult>;
  /** Renames the sub-topic, unless it has changed since the form was shown. */
  updateSubtopic(
    topicId: string,
    subtopicId: string,
    values: SubtopicUpdate,
    actor: Actor,
    precondition: EditPrecondition<SubtopicRow>,
  ): Promise<UpdateSubtopicResult>;
  /** Removes the sub-topic and its placements on every indicator version. */
  deleteSubtopic(topicId: string, subtopicId: string, actor: Actor): Promise<DeleteSubtopicResult>;
  /**
   * The indicators tagged to the topic, highlighted ones first, then by name. Undefined when there
   * is no such topic.
   */
  listIndicators(topicId: string): Promise<TopicTaggedIndicatorRow[] | undefined>;
  /** The published indicators not tagged to the topic, by name. */
  listTaggableIndicators(topicId: string): Promise<TopicIndicatorRow[] | undefined>;
  /** Tags each indicator on its published and unpublished versions. See `tagIndicators`. */
  tagIndicators(
    topicId: string,
    tags: readonly TopicIndicatorTag[],
    actor: Actor,
  ): Promise<TagIndicatorsResult>;
  /** Untags the indicator from its published and unpublished versions. */
  untagIndicator(topicId: string, indicatorId: string, actor: Actor): Promise<UntagIndicatorResult>;
  /** Highlights a tagged indicator on the topic's page, or stops highlighting it. */
  setIndicatorHighlighted(
    topicId: string,
    indicatorId: string,
    highlighted: boolean,
    actor: Actor,
  ): Promise<HighlightIndicatorResult>;
  /** Every field of the topic's page content. Undefined when there is no such topic. */
  findContent(topicId: string): Promise<TopicContentRow | undefined>;
  /** Saves one field of the topic's page content, unless that field has changed since. */
  updateContent(
    topicId: string,
    field: TopicContentField,
    text: string,
    actor: Actor,
    precondition: EditPrecondition<string>,
  ): Promise<UpdateTopicContentResult>;
}

/** The publisher's view of indicators: every status, unlike the public repository. */
export interface InternalIndicatorRepository {
  /**
   * The dashboard's lists. Each takes the dashboard's search, which keeps the indicators whose
   * name or creator's name holds every word of it.
   */
  listPage(
    page: number,
    pageSize: number,
    scope: IndicatorListScope,
    search?: string,
    sort?: IndicatorSort,
  ): Promise<IndicatorAdminRows>;
  /** The open submissions in scope, waiting for reviewers or in review, oldest first. */
  listUnderReview(
    scope: IndicatorListScope,
    search?: string,
    sorts?: IndicatorsUnderReviewSorts,
  ): Promise<IndicatorsUnderReviewRows>;
  /** The submissions in review assigned to the reviewer, oldest first. */
  listToReview(
    reviewerId: string,
    search?: string,
    sort?: IndicatorSort,
  ): Promise<IndicatorAdminListRow[]>;
  /** The approved drafts in scope, pending scheduling or scheduled, soonest date first. */
  listScheduled(
    scope: IndicatorListScope,
    search?: string,
    sort?: IndicatorSort,
  ): Promise<IndicatorAdminListRow[]>;
  /** The submitted updates in scope waiting for the core team's decision, oldest first. */
  listAwaitingDecision(
    scope: IndicatorListScope,
    search?: string,
    sort?: IndicatorSort,
  ): Promise<IndicatorAdminListRow[]>;
  findById(id: string): Promise<IndicatorAdminDetailRow | undefined>;
  /** The indicator's team and draft reviewers, for an access check, or undefined with none. */
  findAccess(id: string): Promise<IndicatorAccessRow | undefined>;
  /** The draft and whether anything is published, read together for the task list. */
  findDraftState(id: string): Promise<IndicatorDraftStateRow | undefined>;
  /** The published version's answers, which an update is compared with; undefined with none. */
  findPublishedAnswers(id: string): Promise<IndicatorDraft | undefined>;
  /** The notes for reviewers, from the draft or else the published version. */
  findNotesForReviewers(id: string): Promise<IndicatorNotesForReviewersRow | undefined>;
  /** What the indicator's history is made from, or undefined with none. */
  findHistory(id: string): Promise<IndicatorHistoryRow | undefined>;
  createDraft(
    id: string,
    attributes: NewIndicatorDraftAttributes,
    actor: Actor,
    teamId: string,
  ): Promise<CreateIndicatorDraftResult>;
  /** Saves a form's answers, unless the draft has changed since the form was shown. */
  updateDraft(
    indicatorId: string,
    task: IndicatorTaskKey,
    attributes: IndicatorDraftAttributes,
    lists: IndicatorDraftLists,
    actor: Actor,
    precondition: EditPrecondition<IndicatorDraft>,
  ): Promise<UpdateIndicatorDraftResult>;
  /** Opens a draft from the published version, copying its columns and lists. */
  draftFromPublished(indicatorId: string, actor: Actor): Promise<CreateDraftFromPublishedResult>;
  /**
   * Submits the draft for approval, or resubmits it once its requested changes are answered, as
   * long as it is complete and `draftUpdatedAt` is current. A resubmission keeps its reviewers who
   * are in `roleHolderIds`.
   */
  submit(
    indicatorId: string,
    draftUpdatedAt: Date,
    roleHolderIds: readonly string[],
    actor: Actor,
  ): Promise<IndicatorStepResult<'changed' | 'incomplete' | 'flagged' | 'no_response'>>;
  /**
   * Deletes the draft, as long as no review has started on it, `draftUpdatedAt` is current and no
   * upload to it is running. A new indicator is deleted with its draft.
   */
  discardDraft(
    indicatorId: string,
    draftUpdatedAt: Date,
    actor: Actor,
  ): Promise<DiscardDraftResult>;
  /** Withdraws the draft's submission, unlocking the draft, as long as it is the one numbered. */
  withdraw(
    indicatorId: string,
    submissionNumber: number,
    actor: Actor,
  ): Promise<IndicatorStepResult<'changed'>>;
  /**
   * Assigns or changes the reviewers, each one of `roleHolderIds`, as long as the submission and
   * reviewers shown are current.
   */
  assignReviewers(
    indicatorId: string,
    assignment: ReviewerAssignment,
    roleHolderIds: readonly string[],
    actor: Actor,
  ): Promise<IndicatorStepResult<'changed' | 'not_a_reviewer'>>;
  /** Records an assigned reviewer's response, which ends the submission they were shown. */
  respond(
    indicatorId: string,
    response: ReviewResponse,
    actor: Actor,
  ): Promise<RespondToReviewResult>;
  /** Records the core team's decision on the submitted update, as long as it is the one shown. */
  decideUpdate(
    indicatorId: string,
    decision: UpdateDecisionBody,
    actor: Actor,
  ): Promise<DecideUpdateResult>;
  /**
   * Confirms an approved draft's publication date, scheduling it, or changes a scheduled one's,
   * as long as the stored date is the one shown.
   */
  schedule(
    indicatorId: string,
    schedule: PublicationSchedule,
    actor: Actor,
  ): Promise<IndicatorStepResult<'changed'>>;
  /** The draft's latest round of review and the publisher's reply, or undefined with no indicator. */
  findRevisionRound(id: string): Promise<RevisionRoundRow | undefined>;
  /** Writes the publisher's reply to the round, unless it has changed since the page was shown. */
  saveRevisionResponse(
    indicatorId: string,
    text: string,
    precondition: EditPrecondition<RevisionReply>,
    actor: Actor,
  ): Promise<SaveRevisionResponseResult>;
}

/** The confidence interval methods a publisher chooses from. */
export interface InternalCiMethodRepository {
  list(): Promise<CiMethodRow[]>;
  findById(id: string): Promise<CiMethodRow | undefined>;
}

/** The reviewers an IMRG manager chooses from. */
export interface InternalReviewerRepository {
  /** Those of `roleHolderIds` who may review the indicator, with how many each is reviewing. */
  listOptions(indicatorId: string, roleHolderIds: readonly string[]): Promise<ReviewerOption[]>;
}

/** The people and teams FPHD knows, as their sign-ins report them. */
export interface InternalUserRepository {
  recordSignIn(signIn: SignIn): Promise<string>;
  findContext(
    issuer: string,
    oid: string,
    groupIds: readonly string[],
    parentGroupIds: readonly string[],
  ): Promise<UserContext | undefined>;
  /** The `app_user` ids of those with these Entra object ids who have signed in. */
  findIds(issuer: string, oids: readonly string[]): Promise<string[]>;
  findTeamNames(teamIds: readonly string[]): Promise<Record<string, string>>;
}

/** The assigned reviewers' notes on an indicator, which only their author edits. */
export interface InternalReviewerNoteRepository {
  /** Every reviewer's notes on the indicator's draft, newest first. */
  list(indicatorId: string): Promise<ListedReviewerNoteRow[]>;
  /** Adds a note, as long as the actor is assigned to the draft's latest submission. */
  add(indicatorId: string, text: string, actor: Actor): Promise<AddReviewerNoteResult>;
  /** Edits one of the actor's notes, unless it has changed since the form was shown. */
  update(
    indicatorId: string,
    noteId: string,
    text: string,
    precondition: EditPrecondition<Pick<ReviewerNoteRow, 'text'>>,
    actor: Actor,
  ): Promise<UpdateReviewerNoteResult>;
}

/** The topics and classifications a publisher tags an indicator with. */
export interface InternalTagRepository {
  listOptions(): Promise<TagOptions>;
}

/** The providers of data, and their sources, a publisher chooses from. */
export interface InternalDataProviderRepository {
  list(): Promise<DataProviderRow[]>;
}

/**
 * Data table uploads for a draft: loading a stored file, the result of the latest upload, and
 * checking the uploaded table.
 */
export interface InternalDataUploadRepository {
  /** The indicator's draft version, null without a draft, undefined with no indicator. */
  findDraft(indicatorId: string): Promise<UploadDraftRow | null | undefined>;
  findLatest(draftId: string): Promise<LatestDataUploadRow | undefined>;
  process(
    upload: DataUpload,
    openFile: () => Promise<Readable>,
    signal: AbortSignal,
  ): Promise<ProcessDataUploadResult>;
  /** Refreshes the planner's statistics after a load, answering the milliseconds it took. */
  analyzeObservations(): Promise<number>;
  findDraftDataTable(indicatorId: string): Promise<FindDraftDataTableResult>;
  readPage(dataTable: DraftDataTableRow, request: DataTablePageRequest): Promise<DataTablePage>;
  /** The values the data table can be filtered by, of one column or matching a search. */
  listValues(
    dataTable: FilterableDataTable,
    query: DataTableValuesQuery,
  ): Promise<DataTableColumnValues[]>;
  /** Confirms the draft's data table, as long as the draft still uses the batch named. */
  confirm(indicatorId: string, batchId: string, actor: Actor): Promise<ConfirmDataTableResult>;
  /** One list of the reference data a data table's names and codes are matched to. */
  listReferenceData(list: DataTableReferenceList): Promise<DataTableReferenceRows>;
}

/** The value types and units a publisher chooses from. */
export interface InternalValueTypeAndUnitRepository {
  listOptions(): Promise<ValueTypeAndUnitOptions>;
}

/**
 * Everything the internal-only routes read and write, mirroring `Repositories` in `@fphd/db`.
 * Queries live here so the artefact-boundary check keeps them out of the public image.
 */
export interface InternalRepositories {
  ciMethods: InternalCiMethodRepository;
  dataProviders: InternalDataProviderRepository;
  dataUploads: InternalDataUploadRepository;
  indicators: InternalIndicatorRepository;
  preview: InternalPreviewRepository;
  reviewerNotes: InternalReviewerNoteRepository;
  reviewers: InternalReviewerRepository;
  tags: InternalTagRepository;
  topics: InternalTopicRepository;
  users: InternalUserRepository;
  valueTypesAndUnits: InternalValueTypeAndUnitRepository;
}

export function createInternalRepositories(db: Database): InternalRepositories {
  return {
    ciMethods: {
      list: () => listCiMethods(db),
      findById: (id) => getCiMethodById(db, id),
    },
    dataProviders: {
      list: () => listDataProviders(db),
    },
    preview: {
      findVersion: (indicatorId) => findPreviewVersion(db, indicatorId),
      repositoriesFor: (version) => createPreviewRepositories(db, version),
    },
    dataUploads: {
      findDraft: (indicatorId) => findUploadDraftVersion(db, indicatorId),
      findLatest: (draftId) => getLatestDataUpload(db, draftId),
      process: (upload, openFile, signal) => processDataUpload(db, upload, openFile, signal),
      analyzeObservations: () => analyzeObservations(db),
      findDraftDataTable: (indicatorId) => findDraftDataTable(db, indicatorId),
      readPage: (dataTable, request) => readDataTablePage(db, dataTable, request),
      listValues: (dataTable, query) => listDataTableValues(db, dataTable, query),
      confirm: (indicatorId, batchId, actor) => confirmDataTable(db, indicatorId, batchId, actor),
      listReferenceData: (list) => listDataTableReferenceData(db, list),
    },
    indicators: {
      listPage: (page, pageSize, scope, search, sort) =>
        listIndicatorsPage(db, page, pageSize, scope, search, sort),
      listUnderReview: (scope, search, sorts) =>
        listIndicatorsUnderReview(db, scope, search, sorts),
      listToReview: (reviewerId, search, sort) =>
        listIndicatorsToReview(db, reviewerId, search, sort),
      listScheduled: (scope, search, sort) => listIndicatorsScheduled(db, scope, search, sort),
      listAwaitingDecision: (scope, search, sort) =>
        listUpdatesAwaitingDecision(db, scope, search, sort),
      findById: (id) => getIndicatorById(db, id),
      findAccess: (id) => findIndicatorAccess(db, id),
      findDraftState: (id) => getIndicatorDraftState(db, id),
      findPublishedAnswers: (id) => getPublishedAnswers(db, id),
      findNotesForReviewers: (id) => getIndicatorNotesForReviewers(db, id),
      findHistory: (id) => findIndicatorHistory(db, id),
      createDraft: (id, attributes, actor, teamId) =>
        createIndicatorDraft(db, id, attributes, actor, teamId),
      updateDraft: (indicatorId, task, attributes, lists, actor, precondition) =>
        updateIndicatorDraft(db, indicatorId, task, attributes, lists, actor, precondition),
      draftFromPublished: (indicatorId, actor) => createDraftFromPublished(db, indicatorId, actor),
      submit: (indicatorId, draftUpdatedAt, roleHolderIds, actor) =>
        submitIndicator(db, indicatorId, draftUpdatedAt, roleHolderIds, actor),
      discardDraft: (indicatorId, draftUpdatedAt, actor) =>
        discardDraft(db, indicatorId, draftUpdatedAt, actor),
      withdraw: (indicatorId, submissionNumber, actor) =>
        withdrawSubmission(db, indicatorId, submissionNumber, actor),
      assignReviewers: (indicatorId, assignment, roleHolderIds, actor) =>
        assignReviewers(db, indicatorId, assignment, roleHolderIds, actor),
      respond: (indicatorId, response, actor) => respondToReview(db, indicatorId, response, actor),
      decideUpdate: (indicatorId, decision, actor) =>
        decideUpdate(db, indicatorId, decision, actor),
      schedule: (indicatorId, schedule, actor) =>
        schedulePublication(db, indicatorId, schedule, actor),
      findRevisionRound: (id) => getRevisionRound(db, id),
      saveRevisionResponse: (indicatorId, text, precondition, actor) =>
        saveRevisionResponse(db, indicatorId, text, precondition, actor),
    },
    reviewerNotes: {
      list: (indicatorId) => listReviewerNotes(db, indicatorId),
      add: (indicatorId, text, actor) => addReviewerNote(db, indicatorId, text, actor),
      update: (indicatorId, noteId, text, precondition, actor) =>
        updateReviewerNote(db, indicatorId, noteId, text, precondition, actor),
    },
    reviewers: {
      listOptions: (indicatorId, roleHolderIds) =>
        listReviewerOptions(db, indicatorId, roleHolderIds),
    },
    tags: {
      listOptions: () => listTagOptions(db),
    },
    topics: {
      list: () => listTopicsWithEditor(db),
      findById: (id) => getTopicById(db, id),
      create: (values, actor) => createTopic(db, values, actor),
      update: (id, values, actor, precondition) => updateTopic(db, id, values, actor, precondition),
      changeStatus: (id, change, actor) => changeTopicStatus(db, id, change, actor),
      listSubtopics: (topicId) => listSubtopics(db, topicId),
      createSubtopic: (topicId, values, actor) => createSubtopic(db, topicId, values, actor),
      updateSubtopic: (topicId, subtopicId, values, actor, precondition) =>
        updateSubtopic(db, topicId, subtopicId, values, actor, precondition),
      deleteSubtopic: (topicId, subtopicId, actor) =>
        deleteSubtopic(db, topicId, subtopicId, actor),
      listIndicators: (topicId) => listTopicIndicators(db, topicId),
      listTaggableIndicators: (topicId) => listTaggableIndicators(db, topicId),
      tagIndicators: (topicId, tags, actor) => tagIndicators(db, topicId, tags, actor),
      untagIndicator: (topicId, indicatorId, actor) =>
        untagIndicator(db, topicId, indicatorId, actor),
      setIndicatorHighlighted: (topicId, indicatorId, highlighted, actor) =>
        setIndicatorHighlighted(db, topicId, indicatorId, highlighted, actor),
      findContent: (topicId) => getTopicContent(db, topicId),
      updateContent: (topicId, field, text, actor, precondition) =>
        updateTopicContent(db, topicId, field, text, actor, precondition),
    },
    users: {
      recordSignIn: (signIn) => recordSignIn(db, signIn),
      findContext: (issuer, oid, groupIds, parentGroupIds) =>
        findUserContext(db, issuer, oid, groupIds, parentGroupIds),
      findIds: (issuer, oids) => findUserIds(db, issuer, oids),
      findTeamNames: (teamIds) => findTeamNames(db, teamIds),
    },
    valueTypesAndUnits: {
      listOptions: () => listValueTypeAndUnitOptions(db),
    },
  };
}
