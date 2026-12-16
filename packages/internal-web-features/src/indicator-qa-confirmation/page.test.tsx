// @vitest-environment jsdom
import { serviceName } from '@fphd/ui';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';

import { noRefusal } from '../testing.ts';
import { QaConfirmationPage } from './page.tsx';

afterEach(cleanup);

// The error summary's links read router state, so the page renders inside a router.
function renderPage(props: Partial<Parameters<typeof QaConfirmationPage>[0]> = {}) {
  return render(
    <MemoryRouter>
      <QaConfirmationPage {...noRefusal} isUpdate={false} values={{ qaConfirmed: '' }} {...props} />
    </MemoryRouter>,
  );
}

function yes() {
  return screen.getByLabelText('Yes') as HTMLInputElement;
}

describe('QaConfirmationPage', () => {
  it.each([
    [false, 'Have you done a QA check for this indicator?', 'this indicator'],
    [true, 'Have you done a QA check for this update?', 'this update'],
  ])('asks the question as the page heading, for an update %s', (isUpdate, question, draft) => {
    renderPage({ isUpdate });

    const heading = screen.getByRole('heading', { level: 1, name: question });

    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(heading.closest('legend')).not.toBeNull();
    expect(document.title).toBe(`${question} - ${serviceName} - GOV.UK`);
    expect(
      screen.getByText(`You must be a different team member to the one who created ${draft}`),
    ).toBeTruthy();
  });

  it('offers one Yes box, unticked until the check is saved as done', () => {
    renderPage();

    const boxes = within(screen.getByRole('group')).getAllByRole('checkbox') as HTMLInputElement[];

    expect(boxes).toHaveLength(1);
    expect(yes().name).toBe('qaConfirmed');
    expect(yes().value).toBe('yes');
    expect(yes().checked).toBe(false);
  });

  it('shows a saved check ticked, so the draft can be revisited', () => {
    renderPage({ values: { qaConfirmed: 'yes' } });

    expect(yes().checked).toBe(true);
  });

  it('links the refusal to the box', () => {
    const message = 'You created this indicator, so a different team member must do the QA check';
    const { container } = renderPage({ fieldErrors: { qaConfirmed: message } });

    const link = within(screen.getByRole('alert')).getByRole('link');

    expect(link.textContent).toBe(message);
    expect(link.getAttribute('href')).toBe(`#${yes().id}`);
    expect(container.querySelectorAll('.govuk-form-group--error')).toHaveLength(1);
  });
});
