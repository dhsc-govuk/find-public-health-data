import type { IndicatorStatus } from '@fphd/utils/indicator-status';

import newIndicatorDiagram from '../../indicator-workflow-new.svg?url';
import updateDiagram from '../../indicator-workflow-update.svg?url';

/** The URL the web app's build serves each workflow diagram at. */
const WORKFLOW_DIAGRAM_URLS = {
  new: newIndicatorDiagram,
  live: updateDiagram,
} as const satisfies Readonly<Record<IndicatorStatus, string>>;

/** What each diagram follows, as its description names it. */
const WORKFLOW_DIAGRAM_SUBJECTS = {
  new: 'a new indicator',
  live: 'an update',
} as const satisfies Readonly<Record<IndicatorStatus, string>>;

/** A workflow diagram drawn from the step table, described for those who cannot see it. */
export function WorkflowDiagramImage({
  indicatorStatus,
  className,
}: {
  indicatorStatus: IndicatorStatus;
  className: string;
}) {
  return (
    <img
      alt={`Diagram of each status ${WORKFLOW_DIAGRAM_SUBJECTS[indicatorStatus]} moves through and who moves it on.`}
      className={className}
      src={WORKFLOW_DIAGRAM_URLS[indicatorStatus]}
    />
  );
}
