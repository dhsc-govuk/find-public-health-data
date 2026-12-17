import { createDocumentMeta } from '@fphd/ui';
import { data } from 'react-router';

import { AccessDeniedPage } from './page.tsx';

export function loader() {
  return data(null, { status: 403 });
}

export const meta = createDocumentMeta('Access denied');

export function AccessDeniedRoute() {
  return <AccessDeniedPage />;
}

export default AccessDeniedRoute;
