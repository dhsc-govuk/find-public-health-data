// @vitest-environment jsdom

import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';

import { addIntent, removeIntent } from '../form/list-form.ts';
import {
  HIGHLIGHT_CHANGE_FIELD,
  HIGHLIGHT_UNANSWERED,
  TAG_CHOICES_CHANGED,
  UNTAG_UNANSWERED,
} from './indicator-loader.ts';
import {
  HighlightIndicatorPage,
  IndicatorsTab,
  TagIndicatorsPage,
  tagIndicatorsHeading,
  UntagIndicatorPage,
} from './indicator-pages.tsx';
import {
  highlightIndicatorPath,
  tagIndicatorsPath,
  topicOverviewPath,
  untagIndicatorPath,
} from './paths.ts';
import {
  NO_SUBTOPIC,
  NO_TAGS,
  SELECT_INDICATOR,
  TAGGED_INDICATOR_FIELD,
  TAGGED_SUBTOPIC_FIELD,
} from './tag-form.ts';

afterEach(cleanup);

const TOPIC_ID = '019a1b2c-3d4e-7f60-8a9b-0c1d2e3f4a5b';
const topic = { id: TOPIC_ID, title: 'Smoking' };
const asthma = {
  id: '019a1b2c-3d4e-7f60-8a9b-0c1d2e3f4a61',
  name: 'Asthma admissions',
  highlighted: false,
};
const quitting = {
  id: '019a1b2c-3d4e-7f60-8a9b-0c1d2e3f4a62',
  name: 'Quitting at four weeks',
  highlighted: false,
};
const cessation = { id: '019a1b2c-3d4e-7f60-8a9b-0c1d2e3f4a71', title: 'Cessation' };

// The pages' links read router state, so they render inside a router.
function renderInRouter(page: ReactNode) {
  return render(<MemoryRouter>{page}</MemoryRouter>);
}

describe('IndicatorsTab', () => {
  it('links to the tag page and says so when the topic has no indicators', () => {
    renderInRouter(<IndicatorsTab indicators={[]} search="" taggedCount={0} topicId={TOPIC_ID} />);

    expect(screen.getByRole('link', { name: 'Tag indicators' }).getAttribute('href')).toBe(
      tagIndicatorsPath(TOPIC_ID),
    );
    expect(screen.getByText('No indicators tagged to this topic yet')).toBeTruthy();
    expect(screen.queryByRole('search')).toBeNull();
  });

  it('lists the indicators, saying which are highlighted, with links to change that and to untag', () => {
    renderInRouter(
      <IndicatorsTab
        indicators={[{ ...quitting, highlighted: true }, asthma]}
        search=""
        taggedCount={2}
        topicId={TOPIC_ID}
      />,
    );

    const table = screen.getByRole('table', {
      name: 'Indicators tagged to this topic, highlighted first, then by name',
    });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual(['Indicator', 'Highlighted', 'Actions']);
    expect(
      within(table)
        .getAllByRole('row')
        .slice(1)
        .map((row) => within(row).getByText(/^(Yes|No)$/).textContent),
    ).toEqual(['Yes', 'No']);
    expect(screen.getByRole('link', { name: 'Untag Asthma admissions' }).getAttribute('href')).toBe(
      untagIndicatorPath(TOPIC_ID, asthma.id),
    );
    expect(
      screen.getByRole('link', { name: 'Highlight Asthma admissions' }).getAttribute('href'),
    ).toBe(highlightIndicatorPath(TOPIC_ID, asthma.id));
    expect(
      screen.getByRole('link', { name: 'Unhighlight Quitting at four weeks' }).getAttribute('href'),
    ).toBe(highlightIndicatorPath(TOPIC_ID, quitting.id));
  });

  it('searches with a GET back to the overview that keeps the tab', () => {
    renderInRouter(
      <IndicatorsTab indicators={[asthma]} search="asthma" taggedCount={2} topicId={TOPIC_ID} />,
    );

    const input = screen.getByRole('searchbox', { name: 'Search indicators by name' });
    const searchForm = input.closest('form');
    expect(searchForm?.getAttribute('method')).toBe('get');
    expect(searchForm?.getAttribute('action')).toBe(topicOverviewPath(TOPIC_ID));
    expect(input.getAttribute('name')).toBe('q');
    expect((input as HTMLInputElement).value).toBe('asthma');
    expect(
      searchForm?.querySelector<HTMLInputElement>('input[type="hidden"][name="tab"]')?.value,
    ).toBe('indicators');
  });

  it('says so when a search matches none of the indicators', () => {
    renderInRouter(
      <IndicatorsTab indicators={[]} search="nothing" taggedCount={2} topicId={TOPIC_ID} />,
    );

    expect(screen.getByText('No indicators match your search')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });
});

describe('TagIndicatorsPage', () => {
  const page = {
    topic,
    taggable: [asthma, quitting],
    subtopics: [cessation],
    values: NO_TAGS,
  };

  it('asks which indicators to tag to the topic, in its h1 and title', () => {
    renderInRouter(<TagIndicatorsPage {...page} />);

    expect(
      screen.getByRole('heading', { level: 1, name: "Select indicators to tag to 'Smoking'" }),
    ).toBeTruthy();
    expect(tagIndicatorsHeading(undefined)).toBe('Select indicators to tag');
  });

  it('offers the indicators and, for a topic with sub-topics, No sub-topic among them', () => {
    renderInRouter(<TagIndicatorsPage {...page} />);

    const indicators = screen.getByLabelText('Add an indicator') as HTMLSelectElement;
    expect([...indicators.options].map(({ text }) => text)).toEqual([
      'Select an indicator',
      'Asthma admissions',
      'Quitting at four weeks',
    ]);
    const subtopics = screen.getByLabelText('Select a sub-topic') as HTMLSelectElement;
    expect([...subtopics.options].map(({ text, value }) => [text, value])).toEqual([
      ['Select a sub-topic', ''],
      ['No sub-topic', NO_SUBTOPIC],
      ['Cessation', cessation.id],
    ]);
    expect(screen.getByRole('button', { name: 'Add indicator' }).getAttribute('value')).toBe(
      addIntent(),
    );
  });

  it('starts the picker empty again once the list changes', async () => {
    const enhancedPicker = () =>
      waitFor(() => {
        const combobox = screen.getByRole('combobox', { name: 'Add an indicator' });
        if (!(combobox instanceof HTMLInputElement)) throw new Error('Not enhanced yet');
        return combobox;
      });
    const { rerender } = renderInRouter(
      <TagIndicatorsPage {...page} values={{ ...NO_TAGS, addIndicator: asthma.id }} />,
    );
    expect((await enhancedPicker()).value).toBe('Asthma admissions');

    rerender(
      <MemoryRouter>
        <TagIndicatorsPage
          {...page}
          values={{ ...NO_TAGS, tags: [{ indicatorId: asthma.id, subtopicId: null }] }}
        />
      </MemoryRouter>,
    );

    await waitFor(async () => expect((await enhancedPicker()).value).toBe(''));
  });

  it('asks no sub-topic question for a topic without sub-topics', () => {
    renderInRouter(<TagIndicatorsPage {...page} subtopics={[]} />);

    expect(screen.queryByLabelText('Select a sub-topic')).toBeNull();
  });

  it('lists the indicators added, carries them in hidden fields, and offers the rest', () => {
    const { container } = renderInRouter(
      <TagIndicatorsPage
        {...page}
        values={{
          ...NO_TAGS,
          tags: [{ indicatorId: asthma.id, subtopicId: cessation.id }],
        }}
      />,
    );

    const table = screen.getByRole('table', { name: 'Indicators to tag' });
    expect(table.textContent).toContain('Asthma admissions');
    expect(table.textContent).toContain('Cessation');
    expect(
      screen.getByRole('button', { name: 'Remove Asthma admissions' }).getAttribute('value'),
    ).toBe(removeIntent(0));
    expect(
      container.querySelector<HTMLInputElement>(`input[name="${TAGGED_INDICATOR_FIELD}"]`)?.value,
    ).toBe(asthma.id);
    expect(
      container.querySelector<HTMLInputElement>(`input[name="${TAGGED_SUBTOPIC_FIELD}"]`)?.value,
    ).toBe(cessation.id);
    const indicators = screen.getByLabelText('Add an indicator') as HTMLSelectElement;
    expect([...indicators.options].map(({ text }) => text)).not.toContain('Asthma admissions');
  });

  it('makes Continue the button Enter presses, ahead of the Remove buttons', () => {
    const { container } = renderInRouter(
      <TagIndicatorsPage
        {...page}
        values={{ ...NO_TAGS, tags: [{ indicatorId: asthma.id, subtopicId: null }] }}
      />,
    );

    const first = container.querySelector('form[method="post"] button');
    expect(first?.textContent).toBe('Continue');
    expect(first?.getAttribute('name')).toBeNull();
  });

  it('shows a refusal in the error summary and on its select', () => {
    renderInRouter(
      <TagIndicatorsPage
        {...page}
        fieldErrors={{ addIndicator: SELECT_INDICATOR }}
        formError={TAG_CHOICES_CHANGED}
      />,
    );

    const summary = screen.getByRole('alert');
    expect(summary.textContent).toContain(SELECT_INDICATOR);
    expect(summary.textContent).toContain(TAG_CHOICES_CHANGED);
  });
});

describe('UntagIndicatorPage', () => {
  it('asks whether to untag the indicator, with Yes and No', () => {
    renderInRouter(<UntagIndicatorPage indicator={asthma} />);

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: "Do you want to untag 'Asthma admissions' from this topic?",
      }),
    ).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Yes' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'No' })).toBeTruthy();
  });

  it('says to choose when neither answer was', () => {
    renderInRouter(<UntagIndicatorPage error={UNTAG_UNANSWERED} indicator={asthma} />);

    expect(screen.getByRole('alert').textContent).toContain('Select yes or no');
  });
});

describe('HighlightIndicatorPage', () => {
  it.each([
    [false, "Do you want to highlight 'Asthma admissions'?", 'highlight'],
    [true, "Do you want to unhighlight 'Asthma admissions'?", 'unhighlight'],
  ])('asks, when highlighted is %s, %s', (highlighted, question, change) => {
    const { container } = renderInRouter(
      <HighlightIndicatorPage indicator={{ ...asthma, highlighted }} />,
    );

    expect(screen.getByRole('heading', { level: 1, name: question })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Yes' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'No' })).toBeTruthy();
    expect(
      container.querySelector<HTMLInputElement>(`input[name="${HIGHLIGHT_CHANGE_FIELD}"]`)?.value,
    ).toBe(change);
  });

  it('shows the error when neither answer was chosen', () => {
    renderInRouter(<HighlightIndicatorPage error={HIGHLIGHT_UNANSWERED} indicator={asthma} />);

    expect(screen.getByRole('alert').textContent).toContain('Select yes or no');
  });
});
