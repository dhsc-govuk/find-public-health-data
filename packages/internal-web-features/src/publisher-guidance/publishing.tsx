import { A, WarningText } from '@fphd/ui';
import type { IndicatorStatus } from '@fphd/utils/indicator-status';
import {
  hasUpdateFrequencyReason,
  UPDATE_FREQUENCIES,
  UPDATE_FREQUENCY_LABELS,
} from '@fphd/utils/update-frequency';

import { workflowDiagramPath } from './paths.ts';
import { WorkflowDiagramImage } from './workflow-diagram-image.tsx';

/** What each diagram follows, as its link names it. */
const WORKFLOW_DIAGRAM_LINK_SUBJECTS = {
  new: 'new indicator',
  live: 'update',
} as const satisfies Readonly<Record<IndicatorStatus, string>>;

/**
 * The workflow diagram drawn from the step table. It is shrunk to fit the column, so a link opens a
 * page that shows it at the full width of the window.
 */
function WorkflowDiagram({ indicatorStatus }: { indicatorStatus: IndicatorStatus }) {
  return (
    <figure className="fphd-workflow-diagram">
      <WorkflowDiagramImage
        className="fphd-workflow-diagram__image"
        indicatorStatus={indicatorStatus}
      />
      <figcaption className="govuk-body-s">
        <A href={workflowDiagramPath(indicatorStatus)}>
          Open the {WORKFLOW_DIAGRAM_LINK_SUBJECTS[indicatorStatus]} diagram at full size
        </A>
      </figcaption>
    </figure>
  );
}

export function UpdateFrequency() {
  return (
    <>
      <p className="govuk-body">
        This field is to give consumers an indication of how often new data is added to an
        indicator. It should also be used to indicate when an indicator will no longer be updated.
      </p>
      <p className="govuk-body">The options are:</p>
      <ul className="govuk-list govuk-list--bullet">
        {UPDATE_FREQUENCIES.map((frequency) => (
          <li key={frequency}>
            {UPDATE_FREQUENCY_LABELS[frequency]}
            {hasUpdateFrequencyReason(frequency)
              ? ' - you will need to provide a reason for this'
              : null}
          </li>
        ))}
      </ul>
    </>
  );
}

export function PublishingDate() {
  return (
    <>
      <p className="govuk-body">
        This is the date you propose the indicator or indicator update should be published.
      </p>
      <p className="govuk-body">
        The time between the date you submit for review and the proposed publishing date must be at
        least:
      </p>
      <ul className="govuk-list govuk-list--bullet">
        <li>8 weeks for new indicators</li>
        <li>4 weeks for updates</li>
      </ul>
      <p className="govuk-body">
        If you need to fast-track an indicator or update, you must provide a reason.
      </p>
    </>
  );
}

export function NewIndicatorsReview() {
  return (
    <>
      <WorkflowDiagram indicatorStatus="new" />
      <p className="govuk-body">
        When you submit a new indicator for review, it will be assigned to 2 reviewers. They will
        check through the indicator and its metadata and can then either:
      </p>
      <ul className="govuk-list govuk-list--bullet">
        <li>
          provide feedback before IMRG review, either advising revisions, requesting clarification,
          or both
        </li>
        <li>take the indicator to IMRG review</li>
      </ul>
      <p className="govuk-body">
        If the reviewers advise revisions, they can specify which part of the indicator’s data or
        metadata they suggest needs revising. You will get a notification if this happens.
      </p>
      <p className="govuk-body">When you go into your indicator in the system, you can:</p>
      <ul className="govuk-list govuk-list--bullet">
        <li>see what feedback has been sent</li>
        <li>
          select the relevant tasks and either make changes or continue without making changes
        </li>
        <li>provide a revision and clarification response, as required</li>
        <li>resubmit the indicator for re-review</li>
      </ul>
      <p className="govuk-body">Once the indicator has gone to IMRG review, it will either be:</p>
      <ul className="govuk-list govuk-list--bullet">
        <li>approved for publishing</li>
        <li>rejected with minor revisions needed</li>
        <li>rejected with major revisions needed</li>
      </ul>
      <p className="govuk-body">
        If IMRG requests revisions, they can specify which part of the indicator’s data or metadata
        needs revising. You will get a notification if this happens.
      </p>
      <p className="govuk-body">
        Your available actions are the same as with the pre-IMRG feedback process.
      </p>
      <p className="govuk-body">
        Once the indicator has been approved for publishing, the core DHSC team will confirm the
        publication date. They may change the date from the one you initially proposed. Once the
        publication date has been confirmed, the indicator will go live on the specified date.
      </p>
    </>
  );
}

export function UpdatesReview() {
  return (
    <>
      <WorkflowDiagram indicatorStatus="live" />
      <WarningText>
        In private beta, update uploads currently replace the indicator’s whole data table. To add
        new data or revise some values, you need to upload the complete correct file.
      </WarningText>
      <p className="govuk-body">An update can include any of the following:</p>
      <ul className="govuk-list govuk-list--bullet">
        <li>adding new data - most likely for the most recent time period</li>
        <li>
          revising any existing data, due to recalculation - the service will check the uploaded
          data against the existing data
        </li>
        <li>
          correcting any existing data, due to a previous error - the service will check the
          uploaded data against the existing data
        </li>
        <li>
          replacing all existing data - this will completely replace the existing data, without
          checks
        </li>
        <li>changing any metadata</li>
      </ul>
      <p className="govuk-body">
        If you are revising or correcting data, you need to ensure that facts are consistent. The
        following can change:
      </p>
      <ul className="govuk-list govuk-list--bullet">
        <li>value</li>
        <li>count</li>
        <li>numerator</li>
        <li>denominator</li>
        <li>CI values</li>
      </ul>
      <p className="govuk-body">
        But all other dimensional values must be the same, such as time period, sex or geographic
        area. If any of these other dimensional values are different the system will treat this as a
        new fact in the indicator.
      </p>
      <p className="govuk-body">
        For any update, an update summary will be automatically generated based on what you’re
        changing. If there are any additional notes about what’s changed, you should add these to
        the most relevant metadata field. There is also a dedicated field where you can provide
        additional detail about the update for reviewer use only.
      </p>
      <p className="govuk-body">
        When you submit an update, the core DHSC team will check it and decide whether the update
        should be:
      </p>
      <ul className="govuk-list govuk-list--bullet">
        <li>
          published with visibility in history - for adding new time series data or minor changes to
          metadata
        </li>
        <li>
          published without visibility in history - for minor changes like fixing a typo in metadata
        </li>
        <li>
          sent for IMRG review - for significant changes to the definition or data sources of the
          indicator
        </li>
        <li>revised - if there are clear issues that need to be resolved</li>
      </ul>
      <p className="govuk-body">
        IMRG review and requested revisions will follow the same process as for new indicators.
      </p>
      <p className="govuk-body">
        Once an update has been approved for publishing, the core DHSC team will confirm the
        publication date. They may change the date from the one you initially proposed. Once the
        publication date has been confirmed, the update will go live on the specified date.
      </p>
    </>
  );
}

export function TeamQaCheck() {
  return (
    <>
      <p className="govuk-body">
        Before you submit an indicator or update, a second member of your team must check it. They
        then complete the QA (quality assurance) confirmation task.
      </p>
      <p className="govuk-body">
        The person who does the QA check must not be the person who created the indicator or update.
        They should check for any errors or issues with the data and metadata, and either inform you
        of the issues or they can make corrections themselves.
      </p>
      <p className="govuk-body">
        To complete the task, the person who did the check ticks ‘Yes’ and continues.
      </p>
    </>
  );
}
