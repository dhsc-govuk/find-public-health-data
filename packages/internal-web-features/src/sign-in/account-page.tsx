import { A, Button, PageIntro } from '@fphd/ui';

interface AccountPageProps {
  name: string;
  returnTo: string;
}

/** The signed-in person's account: who they are, and a way to sign out. */
export function AccountPage({ name, returnTo }: AccountPageProps) {
  return (
    <PageIntro title="Your account">
      <p className="govuk-body">
        You are signed in as <strong>{name}</strong>.
      </p>
      <p className="govuk-body">
        <A href={returnTo}>Continue to the service</A>
      </p>
      <form action="/auth/sign-out" method="post">
        <Button type="submit">Sign out</Button>
      </form>
    </PageIntro>
  );
}
