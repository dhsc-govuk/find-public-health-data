// @vitest-environment jsdom

import { SUBTOPIC_NAME_TAKEN, TOPIC_NAME_TAKEN } from '@fphd/internal-api-features/contract';
import { serviceName } from '@fphd/ui';
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';

import { SHOWN_VERSION } from '../testing.ts';
import { REMOVE_SUBTOPIC_UNANSWERED } from './form.ts';
import {
  DeleteTopicPage,
  NewSubtopicPage,
  NewTopicPage,
  RemoveSubtopicPage,
  RenameSubtopicPage,
  RenameTopicPage,
  TopicDashboardPage,
  TopicOverviewPage,
  topicOverviewHeading,
} from './pages.tsx';
import {
  deleteTopicPath,
  NEW_TOPIC_PATH,
  newSubtopicPath,
  removeSubtopicPath,
  renameSubtopicPath,
  renameTopicPath,
  topicOverviewPath,
} from './paths.ts';

afterEach(cleanup);

const topic = {
  id: '019a1b2c-3d4e-7f60-8a9b-0c1d2e3f4a5b',
  slug: 'smoking',
  createdAt: '2026-08-01T09:30:00.000Z',
  title: 'Smoking',
  // 23:30 UTC on the 4th is 00:30 on the 5th in London, the display zone, not the server's.
  updatedAt: '2026-08-04T23:30:00.000Z',
  lastEditedBy: 'Alex Morgan',
  linkedIndicatorCount: 0,
  version: SHOWN_VERSION,
  subtopics: [],
};

const subtopic = {
  id: '019a1b2c-3d4e-7f60-8a9b-0c1d2e3f4a5c',
  slug: 'quitting',
  title: 'Quitting',
  version: SHOWN_VERSION,
};

// The pages' links read router state, so they render inside a router.
function renderInRouter(page: ReactNode) {
  return render(<MemoryRouter>{page}</MemoryRouter>);
}

describe('TopicDashboardPage', () => {
  it('links each topic name to its overview and shows when and by whom it last changed', () => {
    renderInRouter(<TopicDashboardPage topics={[topic]} />);

    expect(screen.getByRole('link', { name: 'Smoking' }).getAttribute('href')).toBe(
      topicOverviewPath(topic.id),
    );
    expect(screen.getByText('5 Aug 2026')).toBeTruthy();
    expect(screen.getByText('Alex Morgan')).toBeTruthy();
  });

  it('heads the page and its columns as the prototype does', () => {
    renderInRouter(<TopicDashboardPage topics={[topic]} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Topics' })).toBeTruthy();
    for (const heading of ['Topic', 'Last edited', 'Last edited by']) {
      expect(screen.getByRole('columnheader', { name: heading })).toBeTruthy();
    }
  });

  it('offers a way to add a topic', () => {
    renderInRouter(<TopicDashboardPage topics={[topic]} />);

    // The GOV.UK button component renders an anchor with role="button", not a plain link.
    const button = screen.getByRole('button', { name: 'Add a topic' });
    expect(button.getAttribute('href')).toBe(NEW_TOPIC_PATH);
    expect(button.className).toContain('govuk-button--success');
  });

  it('shows the message a delete left behind', () => {
    renderInRouter(<TopicDashboardPage notification="Topic deleted" topics={[topic]} />);

    expect(screen.getByText('Topic deleted')).toBeTruthy();
  });
});

describe('TopicOverviewPage', () => {
  it('heads the page with the topic and says when and by whom it last changed', () => {
    renderInRouter(<TopicOverviewPage topic={topic} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Smoking' })).toBeTruthy();
    expect(screen.getByText(/^Last edited/).textContent).toBe(
      'Last edited 5 August 2026 by Alex Morgan',
    );
  });

  it('offers to rename the topic and to view its live page', () => {
    renderInRouter(<TopicOverviewPage topic={topic} />);

    expect(screen.getByRole('link', { name: 'Rename topic' }).getAttribute('href')).toBe(
      renameTopicPath(topic.id),
    );
    expect(screen.getByRole('link', { name: 'View live topic page' }).getAttribute('href')).toBe(
      '/topics/smoking',
    );
  });

  it('offers to delete a topic no indicator links to', () => {
    renderInRouter(<TopicOverviewPage topic={topic} />);

    expect(screen.getByRole('link', { name: 'Delete topic' }).getAttribute('href')).toBe(
      deleteTopicPath(topic.id),
    );
  });

  it.each([
    [1, '1 indicator is linked to this topic.'],
    [3, '3 indicators are linked to this topic.'],
  ])('shows %i linked and says why there is no Delete topic link', (count, sentence) => {
    renderInRouter(<TopicOverviewPage topic={{ ...topic, linkedIndicatorCount: count }} />);

    expect(screen.getByText(new RegExp(`^${sentence}`))).toBeTruthy();
    expect(
      screen.getByText(/You cannot delete a topic while indicators are linked to it/),
    ).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Delete topic' })).toBeNull();
  });

  it('shows the message a create or rename left behind', () => {
    renderInRouter(<TopicOverviewPage notification="Topic renamed" topic={topic} />);

    expect(screen.getByText('Topic renamed')).toBeTruthy();
  });

  it('shows no notification banner when there is nothing to report', () => {
    const { container } = renderInRouter(<TopicOverviewPage topic={topic} />);

    expect(container.querySelector('.govuk-notification-banner')).toBeNull();
  });

  it('lists the sub-topics, each with links to edit and remove it', () => {
    renderInRouter(<TopicOverviewPage topic={{ ...topic, subtopics: [subtopic] }} />);

    expect(screen.getByRole('link', { name: 'Add a sub-topic' }).getAttribute('href')).toBe(
      newSubtopicPath(topic.id),
    );
    expect(screen.getByRole('table', { name: 'Sub-topics, by name' }).textContent).toContain(
      'Quitting',
    );
    expect(screen.getByRole('link', { name: 'Edit Quitting' }).getAttribute('href')).toBe(
      renameSubtopicPath(topic.id, subtopic.id),
    );
    expect(screen.getByRole('link', { name: 'Remove Quitting' }).getAttribute('href')).toBe(
      removeSubtopicPath(topic.id, subtopic.id),
    );
  });

  it('says so, in place of an empty table, when the topic has no sub-topics', () => {
    renderInRouter(<TopicOverviewPage topic={topic} />);

    expect(screen.getByText('This topic has no sub-topics yet.')).toBeTruthy();
    expect(screen.queryByRole('table', { name: 'Sub-topics, by name' })).toBeNull();
  });
});

describe('NewSubtopicPage', () => {
  it('asks for the name of the sub-topic', () => {
    renderInRouter(<NewSubtopicPage />);

    expect(
      screen.getByRole('heading', { level: 1, name: 'What is the name of the sub-topic?' }),
    ).toBeTruthy();
    expect(
      screen.getByRole('textbox', { name: 'What is the name of the sub-topic?' }),
    ).toBeTruthy();
  });

  it('keeps what was typed and links the error to the field when the name is taken', () => {
    renderInRouter(
      <NewSubtopicPage
        fieldErrors={{ title: SUBTOPIC_NAME_TAKEN }}
        values={{ title: 'Quitting' }}
      />,
    );

    expect(screen.getByRole('link', { name: SUBTOPIC_NAME_TAKEN }).getAttribute('href')).toBe(
      '#title-input',
    );
    expect(
      (screen.getByRole('textbox', { name: /name of the sub-topic/ }) as HTMLInputElement).value,
    ).toBe('Quitting');
  });
});

describe('RenameSubtopicPage', () => {
  it("starts from the sub-topic's name and sends back the version it was shown", () => {
    const { container } = renderInRouter(<RenameSubtopicPage subtopic={subtopic} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Change sub-topic name' })).toBeTruthy();
    expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('Quitting');
    expect(
      (container.querySelector('input[name="version"]') as HTMLInputElement | null)?.value,
    ).toBe(SHOWN_VERSION);
  });
});

describe('RemoveSubtopicPage', () => {
  it('asks, as its heading, whether to remove the sub-topic', () => {
    renderInRouter(<RemoveSubtopicPage subtopic={subtopic} />);

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: "Are you sure you want to remove the sub-topic 'Quitting'?",
      }),
    ).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Yes, remove' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'No, do not remove' })).toBeTruthy();
  });

  it('links the unanswered error to the first answer', () => {
    renderInRouter(<RemoveSubtopicPage error={REMOVE_SUBTOPIC_UNANSWERED} subtopic={subtopic} />);

    expect(
      screen.getByRole('link', { name: REMOVE_SUBTOPIC_UNANSWERED }).getAttribute('href'),
    ).toBe(`#${(screen.getByRole('radio', { name: 'Yes, remove' }) as HTMLInputElement).id}`);
  });
});

describe('topicOverviewHeading', () => {
  it("is the topic's name, or a plain heading when the loader failed", () => {
    expect(topicOverviewHeading({ topic })).toBe('Smoking');
    expect(topicOverviewHeading(undefined)).toBe('Topic');
  });
});

describe('NewTopicPage', () => {
  it('asks for the name in its heading, with an empty form that posts back to the same URL', () => {
    const { container } = renderInRouter(<NewTopicPage />);

    expect(
      screen.getByRole('heading', { level: 1, name: 'What is the name of the topic?' }),
    ).toBeTruthy();
    expect(screen.getByLabelText('What is the name of the topic?').getAttribute('value')).toBe('');

    const form = container.querySelector('form');
    expect(form?.getAttribute('method')).toBe('post');
    expect(form?.hasAttribute('action')).toBe(false);
    expect(screen.getByRole('button', { name: 'Continue' })).toBeTruthy();
  });

  it('keeps what was typed and shows the error when a create is rejected', () => {
    renderInRouter(
      <NewTopicPage fieldErrors={{ title: TOPIC_NAME_TAKEN }} values={{ title: 'Smoking' }} />,
    );

    expect(screen.getByLabelText('What is the name of the topic?').getAttribute('value')).toBe(
      'Smoking',
    );
    expect(screen.getByRole('alert').textContent).toContain(TOPIC_NAME_TAKEN);
  });

  it('links the error summary to the field', () => {
    renderInRouter(
      <NewTopicPage
        fieldErrors={{ title: 'Enter the name of the topic' }}
        values={{ title: '' }}
      />,
    );

    const links = [...screen.getByRole('alert').querySelectorAll('a')];
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['#title-input']);
  });

  it('titles the document after the question', () => {
    renderInRouter(<NewTopicPage />);

    expect(document.title).toBe(`What is the name of the topic? - ${serviceName} - GOV.UK`);
  });

  it('starts the title with "Error: " when the submission is rejected', () => {
    renderInRouter(
      <NewTopicPage
        fieldErrors={{ title: 'Enter the name of the topic' }}
        values={{ title: '' }}
      />,
    );

    expect(document.title).toBe(`Error: What is the name of the topic? - ${serviceName} - GOV.UK`);
  });
});

describe('RenameTopicPage', () => {
  it('asks for the new name, pre-filled with the current one', () => {
    renderInRouter(<RenameTopicPage topic={topic} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Change topic name' })).toBeTruthy();
    expect(screen.getByLabelText('Change topic name').getAttribute('value')).toBe('Smoking');
    expect(document.title).toBe(`Change topic name - ${serviceName} - GOV.UK`);
  });

  it('sends back the version of the topic it was shown', () => {
    const { container } = renderInRouter(<RenameTopicPage topic={topic} />);

    expect(container.querySelector<HTMLInputElement>('input[name="version"]')?.value).toBe(
      SHOWN_VERSION,
    );
  });

  it('keeps what was typed and the version a rejected rename answered with', () => {
    const { container } = renderInRouter(
      <RenameTopicPage
        fieldErrors={{ title: TOPIC_NAME_TAKEN }}
        topic={topic}
        values={{ title: 'Cancer' }}
        version="a-later-version"
      />,
    );

    expect(screen.getByLabelText('Change topic name').getAttribute('value')).toBe('Cancer');
    expect(container.querySelector<HTMLInputElement>('input[name="version"]')?.value).toBe(
      'a-later-version',
    );
    expect(document.title).toBe(`Error: Change topic name - ${serviceName} - GOV.UK`);
  });

  it('debounces Continue, so a double click renames the topic once', () => {
    renderInRouter(<RenameTopicPage topic={topic} />);

    expect(
      screen.getByRole('button', { name: 'Continue' }).getAttribute('data-prevent-double-click'),
    ).toBe('true');
  });
});

describe('DeleteTopicPage', () => {
  function renderDeletePage(linkedIndicatorCount = 0) {
    return renderInRouter(<DeleteTopicPage topic={{ ...topic, linkedIndicatorCount }} />);
  }

  it('names the topic being deleted and warns it cannot be undone', () => {
    renderDeletePage();

    expect(screen.getByRole('heading', { name: 'Delete topic' })).toBeTruthy();
    expect(screen.getByText('Smoking', { selector: 'strong' })).toBeTruthy();
    expect(screen.getByText(/This cannot be undone/)).toBeTruthy();
  });

  it('confirms with a warning button in a plain form', () => {
    renderDeletePage();

    const button = screen.getByRole('button', { name: 'Delete topic' });

    expect(button.className).toContain('govuk-button--warning');
    expect(button.closest('form')?.getAttribute('method')).toBe('post');
    expect(button.closest('form')?.hasAttribute('action')).toBe(false);
    expect(button.getAttribute('data-prevent-double-click')).toBe('true');
  });

  it('offers a way back to the topic', () => {
    renderDeletePage();

    expect(screen.getByRole('link', { name: 'Cancel' }).getAttribute('href')).toBe(
      topicOverviewPath(topic.id),
    );
  });

  it('explains that a linked topic cannot be deleted, offering no button', () => {
    renderDeletePage(2);

    expect(screen.getByText(/You cannot delete/).textContent).toBe(
      'You cannot delete Smoking because 2 indicators are linked to it.',
    );
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByRole('link', { name: 'Return to topic' }).getAttribute('href')).toBe(
      topicOverviewPath(topic.id),
    );
  });
});
