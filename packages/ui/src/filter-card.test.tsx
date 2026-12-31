// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CollapsibleFilterCard, FilterChip } from './filter-card.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('CollapsibleFilterCard', () => {
  it.each([true, false])(
    'defaults to expanded only on desktop when requested (desktop: %s)',
    (matches) => {
      vi.stubGlobal('matchMedia', () => ({ matches }));
      render(
        <CollapsibleFilterCard active={false} defaultOpenOnDesktop title="Benchmarks">
          Filters
        </CollapsibleFilterCard>,
      );
      const toggle = screen.getByRole('button', { name: 'Benchmarks' });
      expect(toggle.getAttribute('aria-expanded')).toBe(String(matches));
      fireEvent.click(toggle);
      expect(toggle.getAttribute('aria-expanded')).toBe(String(!matches));
    },
  );

  it('names the card by its title and note, under a level 4 heading', () => {
    render(
      <CollapsibleFilterCard active={false} headingLevel={4} note="3 indicators" title="Best 10%">
        Table
      </CollapsibleFilterCard>,
    );
    expect(screen.getByRole('heading', { level: 4, name: 'Best 10% 3 indicators' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Best 10% 3 indicators' })).toBeTruthy();
  });

  it('server renders the title and enhanced toggle', () => {
    const html = renderToString(
      <CollapsibleFilterCard active={false} title="Topics and types">
        Filters
      </CollapsibleFilterCard>,
    );

    expect(html).toContain('<span>Topics and types</span>');
    expect(html).toContain('class="fphd-filter-card__toggle');
  });

  it('makes the title a heading at the level asked for', () => {
    render(
      <CollapsibleFilterCard active={false} headingLevel={2} title="Topics and types">
        Filters
      </CollapsibleFilterCard>,
    );

    expect(screen.getByRole('heading', { level: 2, name: 'Topics and types' })).toBeTruthy();
  });

  it('leaves the title as plain text with no heading level', () => {
    render(
      <CollapsibleFilterCard active={false} headingLevel={null} title="Geographies">
        Filters
      </CollapsibleFilterCard>,
    );

    expect(screen.queryByRole('heading')).toBeNull();
    expect(screen.getByRole('button', { name: 'Geographies' })).toBeTruthy();
  });

  it('toggles the body', () => {
    render(
      <CollapsibleFilterCard active={false} title="Topics and types">
        Filters
      </CollapsibleFilterCard>,
    );

    const toggle = screen.getByRole('button', { name: 'Topics and types' });
    const body = screen.getByText('Filters');

    expect(body.hidden).toBe(true);

    fireEvent.click(toggle);

    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(body.hidden).toBe(false);

    fireEvent.click(toggle);

    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(body.hidden).toBe(true);
  });
});

describe('FilterChip', () => {
  function Address() {
    const { search } = useLocation();
    return <output>{search}</output>;
  }

  function renderChip(removeUnavailable?: boolean) {
    render(
      <MemoryRouter initialEntries={['/?f=a&f=b']}>
        <FilterChip
          onRemove="/?f=b"
          removeLabel="A"
          value="a"
          {...(removeUnavailable === undefined ? {} : { removeUnavailable })}
        >
          A
        </FilterChip>
        <Address />
      </MemoryRouter>,
    );
    return screen.getByRole('link', { name: 'Remove A filter' });
  }

  it('removes the filter when its link is pressed', () => {
    const remove = renderChip();

    expect(remove.getAttribute('aria-disabled')).toBeNull();
    fireEvent.click(remove);
    expect(screen.getByRole('status').textContent).toBe('?f=b');
  });

  it('marks the remove link unavailable and ignores a press on it when asked', () => {
    const remove = renderChip(true);

    expect(remove.getAttribute('aria-disabled')).toBe('true');
    expect(remove.getAttribute('href')).toBe('/?f=b');
    expect(fireEvent.click(remove)).toBe(false);
    expect(screen.getByRole('status').textContent).toBe('?f=a&f=b');
  });
});
