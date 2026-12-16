// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { loader, WorkflowDiagramPage } from './workflow-diagram-route.tsx';

afterEach(cleanup);

function load(diagram: string) {
  return loader({ params: { diagram } } as never);
}

describe('the workflow diagram page', () => {
  it.each([
    ['new-indicator', 'new'],
    ['update', 'live'],
  ])('shows the diagram the path names: %s', (diagram, indicatorStatus) => {
    expect(load(diagram)).toEqual({ indicatorStatus });
  });

  it('has no page for any other name', () => {
    let thrown: unknown;
    try {
      load('live');
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(Response);
    expect((thrown as Response).status).toBe(404);
  });

  it.each([
    ['new', 'Review process for new indicators', 'a new indicator', 'indicator-workflow-new.svg'],
    ['live', 'Updating indicators', 'an update', 'indicator-workflow-update.svg'],
  ] as const)(
    'heads the %s diagram with its guidance section',
    (status, title, described, file) => {
      render(<WorkflowDiagramPage indicatorStatus={status} />);

      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(title);
      expect(
        screen
          .getByRole('img', {
            name: `Diagram of each status ${described} moves through and who moves it on.`,
          })
          .getAttribute('src')
          ?.endsWith(`/${file}`),
      ).toBe(true);
    },
  );
});
