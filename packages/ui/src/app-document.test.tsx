import { renderToString } from 'react-dom/server';
import { createRoutesStub } from 'react-router';
import { expect, it } from 'vitest';

import { AppDocument } from './app-document.tsx';
import { AppShell } from './app-shell.tsx';

it('gives a page one viewport tag', () => {
  const Routes = createRoutesStub([
    {
      path: '/',
      Component: () => (
        <AppDocument>
          <AppShell audience="Public" navigation={[]}>
            <p>Page content</p>
          </AppShell>
        </AppDocument>
      ),
    },
  ]);

  const html = renderToString(<Routes initialEntries={['/']} />);

  expect(html.match(/<meta name="viewport"/g)).toHaveLength(1);
});
