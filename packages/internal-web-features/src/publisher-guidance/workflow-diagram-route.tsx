import { backLinkHandle, DocumentTitle, titleFromPage } from '@fphd/ui';
import { INDICATOR_STATUSES, type IndicatorStatus } from '@fphd/utils/indicator-status';
import { notFound } from '@fphd/web-server/not-found';
import { type LoaderFunctionArgs, useLoaderData } from 'react-router';

import { publisherGuidancePath, WORKFLOW_DIAGRAM_SLUGS } from './paths.ts';
import { WorkflowDiagramImage } from './workflow-diagram-image.tsx';

/** Each diagram page's heading, which names the guidance section the diagram sits in. */
const WORKFLOW_DIAGRAM_TITLES = {
  new: 'Review process for new indicators',
  live: 'Updating indicators',
} as const satisfies Readonly<Record<IndicatorStatus, string>>;

/** The guidance section each diagram sits in, which the back link returns to. */
const WORKFLOW_DIAGRAM_SECTIONS = {
  new: 'review-process',
  live: 'updating-indicators',
} as const;

/** The diagram the path names. Any other name has no page. */
export function loader({ params }: LoaderFunctionArgs) {
  const indicatorStatus = INDICATOR_STATUSES.find(
    (status) => WORKFLOW_DIAGRAM_SLUGS[status] === params.diagram,
  );
  if (indicatorStatus === undefined) throw notFound();

  return { indicatorStatus };
}

export const meta = titleFromPage;

export const handle = backLinkHandle<Awaited<ReturnType<typeof loader>>>(
  ({ indicatorStatus }) => publisherGuidancePath(WORKFLOW_DIAGRAM_SECTIONS[indicatorStatus]),
  'Back to guidance',
);

/** A workflow diagram at the full width of the window, for reading its labels. */
export function WorkflowDiagramPage({ indicatorStatus }: { indicatorStatus: IndicatorStatus }) {
  const title = WORKFLOW_DIAGRAM_TITLES[indicatorStatus];

  return (
    <>
      <DocumentTitle hasErrors={false} pageTitle={title} />
      <h1 className="govuk-heading-l">{title}</h1>
      <WorkflowDiagramImage
        className="fphd-workflow-diagram-page__image"
        indicatorStatus={indicatorStatus}
      />
    </>
  );
}

export function WorkflowDiagramRoute() {
  const { indicatorStatus } = useLoaderData<typeof loader>();

  return <WorkflowDiagramPage indicatorStatus={indicatorStatus} />;
}

export default WorkflowDiagramRoute;
