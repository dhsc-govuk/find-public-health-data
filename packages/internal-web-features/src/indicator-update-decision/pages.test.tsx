// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';

import { UpdateDecisionPage } from './pages.tsx';

afterEach(cleanup);

describe('UpdateDecisionPage', () => {
  it('asks what should happen to the update as the page heading, with four options', () => {
    render(
      <MemoryRouter>
        <UpdateDecisionPage
          fieldErrors={{}}
          formError={undefined}
          submissionNumber={2}
          values={{ updateDecision: '' }}
        />
      </MemoryRouter>,
    );

    expect(
      screen.getByRole('heading', { level: 1, name: 'What should happen to this update?' }),
    ).toBeTruthy();
    expect(screen.getAllByRole('radio').map((radio) => radio.getAttribute('value'))).toEqual([
      'publish_with_history',
      'publish_without_history',
      'imrg_review',
      'request_revisions',
    ]);
    for (const label of [
      'Publish with visibility in history',
      'Publish without visibility in history',
      'IMRG review',
      'Request revisions',
    ]) {
      expect(screen.getByLabelText(label)).toBeTruthy();
    }
    expect(document.querySelector('input[name="submissionNumber"]')?.getAttribute('value')).toBe(
      '2',
    );
  });

  it('links its error to the first option', () => {
    const message = 'Select what should happen to this update';
    render(
      <MemoryRouter>
        <UpdateDecisionPage
          fieldErrors={{ updateDecision: message }}
          formError={undefined}
          submissionNumber={2}
          values={{ updateDecision: '' }}
        />
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: message }).getAttribute('href')).toBe(
      `#${screen.getByLabelText('Publish with visibility in history').id}`,
    );
  });
});
