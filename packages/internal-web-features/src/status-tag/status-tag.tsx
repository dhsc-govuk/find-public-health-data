import type {
  IndicatorStatus,
  IndicatorTaskStatus,
  TopicStatus,
} from '@fphd/internal-api-features/contract';
import { Tag } from '@fphd/ui';

import type { UpdateTaskStatus } from '../indicator-tasks.ts';
import { type PublishingState, publishingStatus, type TagFace } from './publishing-status.ts';

const INDICATOR_STATUS: Record<IndicatorStatus, TagFace> = {
  new: { label: 'New', standaloneLabel: 'New indicator', colour: 'blue' },
  live: { label: 'Live', standaloneLabel: 'Live indicator', colour: 'teal' },
};

// A topic is a draft until published, and a retired topic is hidden from the public site.
const TOPIC_STATUS: Record<TopicStatus, TagFace> = {
  draft: { label: 'Draft', colour: 'grey' },
  live: { label: 'Live', colour: 'teal' },
  retired: { label: 'Retired', colour: 'grey' },
};

// GOV.UK's task list shows a completed task as plain text, and one still to do, started or not, as
// a blue "Incomplete" tag.
const TASK_STATUS: Record<IndicatorTaskStatus, TagFace | string> = {
  not_started: { label: 'Incomplete', colour: 'blue' },
  in_progress: { label: 'Incomplete', colour: 'blue' },
  completed: 'Completed',
};

// A task on an update reads against the live indicator. The publishing date and the update
// summary have nothing to publish until another task changes, and are tagged complete once saved.
const UPDATE_TASK_STATUS: Record<UpdateTaskStatus, TagFace | string> = {
  changed: { label: 'Changed', colour: 'orange' },
  unchanged: { label: 'Unchanged', colour: 'grey' },
  no_changes: 'No changes to publish',
  incomplete: { label: 'Incomplete', colour: 'blue' },
  complete: { label: 'Complete', colour: 'green' },
};

// A task a review response flagged, until it is saved. On a new indicator, revisions are advised
// before IMRG meets and needed after. On an update, they read as needed in orange whoever asked.
const REVISION_STATUS: Record<'advised' | 'needed' | 'update', TagFace> = {
  advised: { label: 'Revisions advised', colour: 'orange' },
  needed: { label: 'Revisions needed', colour: 'red' },
  update: { label: 'Revisions needed', colour: 'orange' },
};

export type StatusTagProps = (
  | { type: 'indicator'; status: IndicatorStatus }
  | ({ type: 'publishing' } & PublishingState)
  | { type: 'task'; status: IndicatorTaskStatus }
  | { type: 'update-task'; status: UpdateTaskStatus }
  | { type: 'revision'; status: keyof typeof REVISION_STATUS }
  | { type: 'topic'; status: TopicStatus }
) & {
  /**
   * Set false where something else, such as a column header, already names the status: the
   * tag then drops its hidden prefix and uses its short wording.
   */
  labelled?: boolean;
};

// A task's status is already read out with its link, so only the indicator's two and a topic's
// are prefixed.
const PREFIX: Partial<Record<StatusTagProps['type'], string>> = {
  indicator: 'Indicator status: ',
  publishing: 'Publishing status: ',
  topic: 'Topic status: ',
};

function faceOf(props: StatusTagProps): TagFace | string | undefined {
  switch (props.type) {
    case 'indicator':
      return INDICATOR_STATUS[props.status];
    case 'publishing':
      return publishingStatus(props);
    case 'task':
      return TASK_STATUS[props.status];
    case 'update-task':
      return UPDATE_TASK_STATUS[props.status];
    case 'revision':
      return REVISION_STATUS[props.status];
    case 'topic':
      return TOPIC_STATUS[props.status];
  }
}

/** A status as the publisher reads it: the tag's colour and wording are decided here alone. */
export function StatusTag(props: StatusTagProps) {
  const face = faceOf(props);

  if (face === undefined) return null;
  if (typeof face === 'string') return face;

  const labelled = props.labelled !== false;
  const prefix = labelled ? PREFIX[props.type] : undefined;
  const label = labelled ? (face.standaloneLabel ?? face.label) : face.label;

  return (
    <Tag className="fphd-status-tag" classModifiers={face.colour}>
      {prefix === undefined ? null : <span className="govuk-visually-hidden">{prefix}</span>}
      {label}
    </Tag>
  );
}
