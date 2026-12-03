import { A, PageIntro } from '@fphd/ui';

const fingertipsContactUrl =
  'https://fingertips.phe.org.uk/profile/guidance/supporting-information/contactus';

export function ContactPage() {
  return (
    <PageIntro title="Contact us">
      <p className="govuk-body">
        We are currently working on a contact form so that we can direct your enquiry to the right
        place.
      </p>
      <p className="govuk-body">
        If you are an FPHD private beta research participant, please follow the guidance you were
        given in your onboarding information to submit feedback, questions, or requests for support
        to the FPHD team.
      </p>
      <p className="govuk-body">
        Queries relating to the live Fingertips service should be sent via the existing routes -{' '}
        <A href={fingertipsContactUrl}>{fingertipsContactUrl}</A>
      </p>
    </PageIntro>
  );
}
