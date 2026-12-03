import { Button, createDocumentMeta, PageIntro } from '@fphd/ui';

export const meta = createDocumentMeta('Sign-in did not complete');

export default function SignInFailedPage() {
  return (
    <PageIntro title="Sign-in did not complete">
      <p className="govuk-body">
        You were not signed in. This happens if you cancel signing in, or if it takes too long.
      </p>
      <Button href="/sign-in">Try again</Button>
    </PageIntro>
  );
}
