import { PageIntro } from '@fphd/ui';

export function AccessDeniedPage() {
  return (
    <PageIntro title="Access denied">
      <p className="govuk-body">You do not have permission to manage public health data.</p>
    </PageIntro>
  );
}
