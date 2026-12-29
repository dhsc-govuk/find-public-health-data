import { Button, PageIntro } from '@fphd/ui';

export function SignInFailedPage() {
  return (
    <PageIntro title="Sign-in did not complete">
      <p className="govuk-body">
        You were not signed in. This happens if you cancel signing in, or if it takes too long.
      </p>
      <Button href="/sign-in">Try again</Button>
    </PageIntro>
  );
}
