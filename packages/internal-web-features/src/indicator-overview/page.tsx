import {
  DocumentTitle,
  ErrorSummary,
  formatDate,
  GridColumn,
  GridRow,
  NotificationBanner,
  Tabs,
} from '@fphd/ui';

import { IndicatorHeading } from '../status-tag/indicator-heading.tsx';
import { ActionsTab } from './actions-tab.tsx';
import { actionsTabSections } from './actions-tab-sections.ts';
import { History } from './history.tsx';
import type {
  AuthorNotes,
  HistoryItem,
  IndicatorAdminDetail,
  NotesForReviewers as Notes,
  OverviewNotification,
  ReviewerNote,
  ReviewerNoteForm,
} from './loader.ts';
import { NotesForReviewers } from './notes-for-reviewers.tsx';
import { REVIEWER_NOTE_FIELD } from './reviewer-note-form.ts';
import { OtherReviewerNotes, ReviewerNotes } from './reviewer-notes.tsx';

const OVERVIEW_TITLE = 'Indicator overview';

interface OverviewProps {
  /** Whether the user may edit it, which the task list is for. */
  canEdit: boolean;
  /** Whether its preview shows the user only the metadata, as they don't work on it. */
  metadataOnly?: boolean;
  /** Whether the user is an assigned reviewer of the draft's latest submission. */
  isReviewer?: boolean;
  indicator: IndicatorAdminDetail;
  /** What the publisher wrote for the reviewers, for those who may read it. */
  notesForReviewers?: Notes | null;
  /** The user's own notes and the form that adds and edits them, for an assigned reviewer. */
  reviewerNotes?: { notes: readonly ReviewerNote[]; form: ReviewerNoteForm } | null;
  /** Every other reviewer's notes, read only, for those who may read them. */
  otherReviewerNotes?: readonly AuthorNotes[];
  /** What has happened to the indicator, for those who may read it. */
  history?: readonly HistoryItem[] | null;
  /** What the page the publisher came from left to tell them. */
  notification?: OverviewNotification | undefined;
}

interface PublicationDateProps {
  at: string;
  scheduled: boolean;
  /** Why the publisher asks for the date inside the notice period; null when they don't. */
  fastTrackReason: string | null;
}

/**
 * The publisher's date is a proposal until an admin confirms it, which schedules the version.
 * A fast-tracked draft shows the publisher's reason under it.
 */
function PublicationDate({ at, scheduled, fastTrackReason }: PublicationDateProps) {
  return (
    <p className="govuk-body govuk-!-margin-bottom-6">
      <strong>{scheduled ? 'Scheduled' : 'Proposed'} publication date:</strong>{' '}
      <time dateTime={at}>{formatDate(at, 'longWithTime')}</time>
      {fastTrackReason === null ? null : (
        <>
          <br />
          <strong>Fast-track reason:</strong>{' '}
          <span className="fphd-metadata-text">{fastTrackReason}</span>
        </>
      )}
    </p>
  );
}

export function IndicatorOverviewPage({
  canEdit,
  metadataOnly = false,
  isReviewer = false,
  indicator,
  notesForReviewers = null,
  reviewerNotes = null,
  otherReviewerNotes = [],
  history = null,
  notification,
}: OverviewProps) {
  const tabs = [
    {
      id: 'actions',
      label: 'Actions',
      content: (
        <ActionsTab
          sections={actionsTabSections({ canEdit, metadataOnly, indicator, isReviewer })}
          reviewerNotes={
            reviewerNotes === null ? null : (
              <ReviewerNotes indicatorId={indicator.id} {...reviewerNotes} />
            )
          }
          otherReviewerNotes={
            otherReviewerNotes.length === 0 ? null : (
              <OtherReviewerNotes authors={otherReviewerNotes} />
            )
          }
        />
      ),
    },
    ...(history === null
      ? []
      : [{ id: 'history', label: 'History', content: <History items={history} /> }]),
    ...(notesForReviewers === null
      ? []
      : [
          {
            id: 'notes-for-reviewers',
            label: 'Notes for IMRG review',
            content: <NotesForReviewers notes={notesForReviewers} indicator={indicator} />,
          },
        ]),
  ];

  const noteError = reviewerNotes?.form.fieldErrors.reviewerNote;
  const formError = reviewerNotes?.form.formError;
  const errors = noteError === undefined ? [] : [{ name: REVIEWER_NOTE_FIELD, message: noteError }];

  return (
    <>
      <DocumentTitle
        hasErrors={errors.length > 0 || formError !== undefined}
        pageTitle={OVERVIEW_TITLE}
      />
      <ErrorSummary errors={errors} formError={formError} />
      <GridRow>
        <GridColumn width="two-thirds">
          {notification === undefined ? null : (
            <NotificationBanner
              disableAutoFocus
              {...(notification.type === 'success' ? { type: 'success' } : {})}
              {...(notification.colour === undefined
                ? {}
                : { className: `fphd-notification-banner--${notification.colour}` })}
            >
              {notification.text}
            </NotificationBanner>
          )}
          <IndicatorHeading indicator={indicator}>
            {indicator.draftScheduledPublishAt === null ? null : (
              <PublicationDate
                at={indicator.draftScheduledPublishAt}
                fastTrackReason={indicator.draftFastTrackReason}
                scheduled={indicator.draftStatus === 'scheduled'}
              />
            )}
          </IndicatorHeading>
          <Tabs items={tabs} paramKey="tab" />
        </GridColumn>
      </GridRow>
    </>
  );
}
