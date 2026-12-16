// @vitest-environment jsdom

import { SUBTOPIC_NAME_TAKEN, TOPIC_NAME_TAKEN } from '@fphd/internal-api-features/contract';
import { serviceName } from '@fphd/ui';
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';

import { NO_PAGE_CONTENT, SHOWN_VERSION } from '../testing.ts';
import { REMOVE_SUBTOPIC_UNANSWERED, statusChangeUnanswered } from './form.ts';
import {
  NewSubtopicPage,
  NewTopicPage,
  RemoveSubtopicPage,
  RenameSubtopicPage,
  RenameTopicPage,
  StatusChangePage,
  TopicDashboardPage,
  TopicOverviewPage,
  topicOverviewHeading,
} from './pages.tsx';
import {
  NEW_TOPIC_PATH,
  newSubtopicPath,
  removeSubtopicPath,
  renameSubtopicPath,
  renameTopicPath,
  retireTopicPath,
  topicOverviewPath,
  unretireTopicPath,
} from './paths.ts';

afterEach(cleanup);

const topic = {
  id: '019a1b2c-3d4e-7f60-8a9b-0c1d2e3f4a5b',
  slug: 'smoking',
  createdAt: '2026-08-01T09:30:00.000Z',
  title: 'Smoking',
  status: 'live' as const,
  // 23:30 UTC on the 4th is 00:30 on the 5th in London, the display zone, not the server's.
  updatedAt: '2026-08-04T23:30:00.000Z',
  lastEditedBy: 'Alex Morgan',
  version: SHOWN_VERSION,
  subtopics: [],
  pageContent: NO_PAGE_CONTENT,
};

// An overview whose topic has no indicators tagged and no search.
const noIndicators = { indicators: [], taggedCount: 0, search: '', pageContent: [] };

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
    for (const heading of ['Topic', 'Last edited', 'Last edited by', 'Status']) {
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

  it.each([
    ['draft', 'Draft', 'govuk-tag--grey'],
    ['live', 'Live', 'govuk-tag--teal'],
    ['retired', 'Retired', 'govuk-tag--grey'],
  ] as const)(
    "tags a %s topic's status, which the column already names",
    (status, label, colour) => {
      renderInRouter(<TopicDashboardPage topics={[{ ...topic, status }]} />);

      const tag = screen.getByText(label, { selector: '.govuk-tag' });
      expect(tag.className).toContain(colour);
      expect(tag.textContent).toBe(label);
    },
  );
});

describe('TopicOverviewPage', () => {
  it('heads the page with the topic and says when and by whom it last changed', () => {
    renderInRouter(<TopicOverviewPage {...noIndicators} topic={topic} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Smoking' })).toBeTruthy();
    expect(screen.getByText(/^Last edited/).textContent).toBe(
      'Last edited 5 August 2026 by Alex Morgan',
    );
  });

  it("tags the topic's status under its heading, named for a screen reader", () => {
    renderInRouter(<TopicOverviewPage {...noIndicators} topic={{ ...topic, status: 'draft' }} />);

    expect(screen.getByText('Draft', { selector: '.govuk-tag' }).textContent).toBe(
      'Topic status: Draft',
    );
  });

  it('offers a live topic its rename, retire and live page', () => {
    renderInRouter(<TopicOverviewPage {...noIndicators} topic={topic} />);

    expect(screen.getByRole('link', { name: 'Rename topic' }).getAttribute('href')).toBe(
      renameTopicPath(topic.id),
    );
    expect(screen.getByRole('link', { name: 'Retire topic' }).getAttribute('href')).toBe(
      retireTopicPath(topic.id),
    );
    expect(screen.getByRole('link', { name: 'View live topic page' }).getAttribute('href')).toBe(
      '/topics/smoking',
    );
    expect(screen.queryByRole('button', { name: 'Publish topic' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Unretire topic' })).toBeNull();
  });

  it('publishes a draft from a plain form on the overview, which has no live page yet', () => {
    renderInRouter(<TopicOverviewPage {...noIndicators} topic={{ ...topic, status: 'draft' }} />);

    const button = screen.getByRole('button', { name: 'Publish topic' });
    expect(button.className).toContain('govuk-button--success');
    expect(button.closest('form')?.getAttribute('method')).toBe('post');
    expect(button.closest('form')?.getAttribute('action')).toBe(topicOverviewPath(topic.id));
    expect(button.getAttribute('data-prevent-double-click')).toBe('true');
    expect(screen.getByRole('link', { name: 'Rename topic' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'View live topic page' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Retire topic' })).toBeNull();
  });

  it('offers a retired topic its rename and unretire, and no live page', () => {
    renderInRouter(<TopicOverviewPage {...noIndicators} topic={{ ...topic, status: 'retired' }} />);

    expect(screen.getByRole('link', { name: 'Unretire topic' }).getAttribute('href')).toBe(
      unretireTopicPath(topic.id),
    );
    expect(screen.getByRole('link', { name: 'Rename topic' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'View live topic page' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Retire topic' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Publish topic' })).toBeNull();
  });

  it('shows the message a create or rename left behind', () => {
    renderInRouter(
      <TopicOverviewPage {...noIndicators} notification="Topic renamed" topic={topic} />,
    );

    expect(screen.getByText('Topic renamed')).toBeTruthy();
  });

  it('shows no notification banner when there is nothing to report', () => {
    const { container } = renderInRouter(<TopicOverviewPage {...noIndicators} topic={topic} />);

    expect(container.querySelector('.govuk-notification-banner')).toBeNull();
  });

  it('lists the sub-topics, each with links to edit and remove it', () => {
    renderInRouter(
      <TopicOverviewPage {...noIndicators} topic={{ ...topic, subtopics: [subtopic] }} />,
    );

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

  it("shows the topic's page content on a Page content tab", () => {
    renderInRouter(
      <TopicOverviewPage
        {...noIndicators}
        pageContent={[{ field: 'reports', label: 'Reports', html: null }]}
        topic={topic}
      />,
    );

    expect(screen.getByRole('heading', { level: 2, name: 'Page content' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Edit Reports' }).getAttribute('href')).toBe(
      `${topicOverviewPath(topic.id)}/page-content/reports`,
    );
  });

  it('lists the indicators tagged to the topic on an Indicators tab', () => {
    renderInRouter(
      <TopicOverviewPage
        indicators={[{ id: subtopic.id, name: 'Smoking prevalence', highlighted: false }]}
        pageContent={[]}
        search=""
        taggedCount={1}
        topic={topic}
      />,
    );

    expect(
      screen.getByRole('table', {
        name: 'Indicators tagged to this topic, highlighted first, then by name',
      }).textContent,
    ).toContain('Smoking prevalence');
  });

  it('says so, in place of an empty table, when the topic has no sub-topics', () => {
    renderInRouter(<TopicOverviewPage {...noIndicators} topic={topic} />);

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

describe('StatusChangePage', () => {
  it.each(['retire', 'unretire'] as const)(
    'asks, as its heading, whether to %s the topic',
    (change) => {
      renderInRouter(<StatusChangePage change={change} topic={topic} />);

      const question = `Are you sure you want to ${change} the topic 'Smoking'?`;
      expect(screen.getByRole('heading', { level: 1, name: question })).toBeTruthy();
      expect(screen.getByRole('radio', { name: `Yes, ${change}` })).toBeTruthy();
      expect(screen.getByRole('radio', { name: `No, do not ${change}` })).toBeTruthy();
      expect(document.title).toBe(`${question} - ${serviceName} - GOV.UK`);
    },
  );

  it('links the unanswered error to the first answer', () => {
    const error = statusChangeUnanswered('retire');
    renderInRouter(<StatusChangePage change="retire" error={error} topic={topic} />);

    expect(error).toBe('Select whether you want to retire this topic');
    expect(screen.getByRole('link', { name: error }).getAttribute('href')).toBe(
      `#${(screen.getByRole('radio', { name: 'Yes, retire' }) as HTMLInputElement).id}`,
    );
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
