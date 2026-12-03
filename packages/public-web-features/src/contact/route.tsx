import { createDocumentMeta } from '@fphd/ui';

import { ContactPage } from './page.tsx';

export const meta = createDocumentMeta('Contact us');

export function ContactRoute() {
  return <ContactPage />;
}

export default ContactRoute;
