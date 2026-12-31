// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { cloneElement, type KeyboardEventHandler, type ReactElement, type Ref } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PopulationPyramid } from './population-pyramid.tsx';

const width = 644;
const height = 560;

vi.mock('../indicator/charts/chart-elements.tsx', async (original) => {
  const { useEffect } = await import('react');
  return {
    ...(await original<typeof import('../indicator/charts/chart-elements.tsx')>()),
    ChartCanvas: ({
      children,
      chartRef,
      onKeyDown,
      onResize,
    }: {
      children: (id: string) => ReactElement<{ width: number; height: number }>;
      chartRef: Ref<HTMLDivElement>;
      onKeyDown: KeyboardEventHandler;
      onResize: (width: number) => void;
    }) => {
      useEffect(() => onResize(width), [onResize]);
      return (
        // biome-ignore lint/a11y/noStaticElementInteractions: stands in for the shared canvas.
        <div ref={chartRef} onKeyDown={onKeyDown}>
          {cloneElement(children('description'), { width, height })}
        </div>
      );
    },
  };
});

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderPyramid() {
  const { container } = render(
    <PopulationPyramid
      population={{
        name: 'Cornwall',
        year: '2024',
        title: 'Resident population',
        source: 'ONS',
        summary: '',
        hasEngland: true,
        rows: [
          {
            age: '0 to 4',
            male: 2000,
            female: 3000,
            malePct: '2.00',
            femalePct: '3.00',
            englandMale: '2.50',
            englandFemale: '2.40',
          },
          {
            age: '5 and over',
            male: 1,
            female: 4000,
            malePct: '0.01',
            femalePct: '4.00',
            englandMale: '0.90',
            englandFemale: '3.90',
          },
        ],
      }}
    />,
  );
  const chart = container.querySelector('.recharts-wrapper');
  const plot = container.querySelector('.recharts-surface');
  if (!chart || !plot) throw new Error('The pyramid was not drawn');
  return {
    container,
    plot,
    tooltip: () => container.querySelector('.fphd-chart-tooltip')?.textContent,
    hover: (x: number, y: number) => fireEvent.mouseMove(plot, { clientX: x, clientY: y }),
    leave: () => fireEvent.mouseLeave(chart),
    click: (x: number, y: number) => {
      fireEvent.pointerDown(plot, { clientX: x, clientY: y });
      fireEvent.click(plot, { clientX: x, clientY: y });
    },
  };
}

const maleSide = 120;
const femaleSide = 600;
const oldestRow = 100;
const youngestRow = 400;

it('centres the age band title on the axis line', () => {
  const { container } = renderPyramid();
  const title = container.querySelector('.fphd-bar-axis-title');
  expect(title?.textContent).toBe('Age band');
  expect(title?.getAttribute('text-anchor')).toBe('middle');
  expect(title?.getAttribute('x')).toBe(
    container.querySelector('.recharts-yAxis .recharts-cartesian-axis-line')?.getAttribute('x1'),
  );
});

it('picks the side of the row under the pointer and mutes every other bar', async () => {
  const { container, hover, leave, tooltip } = renderPyramid();
  hover(maleSide, youngestRow);
  await vi.waitFor(() =>
    expect(tooltip()).toBe('Age band: 0 to 4Sex: MaleCornwall: 2.00% (2,000 people)England: 2.50%'),
  );
  expect(
    [...container.querySelectorAll('.recharts-bar-rectangle path')].map((bar) =>
      bar.getAttribute('fill'),
    ),
  ).toEqual(['#b1b4b6', '#12436d', '#b1b4b6', '#b1b4b6']);
  leave();
  await vi.waitFor(() => expect(tooltip()).toBeUndefined());
});

it('keeps the tooltip after a click beside a bar until the reader dismisses it', async () => {
  const { click, hover, leave, tooltip } = renderPyramid();
  click(maleSide, oldestRow);
  await vi.waitFor(() => expect(tooltip()).toContain('(1 person)'));
  hover(femaleSide, youngestRow);
  leave();
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(tooltip()).toContain('Age band: 5 and overSex: Male');
  click(femaleSide, youngestRow);
  await vi.waitFor(() => expect(tooltip()).toContain('Age band: 0 to 4Sex: Female'));
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(tooltip()).toBeUndefined();
});

it('moves through ages and sexes with the keyboard', () => {
  const { tooltip } = renderPyramid();
  const chart = screen.getByRole('application', {
    name: /^Resident population pyramid for Cornwall, 2024\./,
  });
  fireEvent.keyDown(chart, { key: 'ArrowDown' });
  expect(tooltip()).toContain('Age band: 5 and overSex: Male');
  fireEvent.keyDown(chart, { key: 'ArrowRight' });
  fireEvent.keyDown(chart, { key: 'End' });
  expect(tooltip()).toContain('Age band: 0 to 4Sex: Female');
  fireEvent.keyDown(chart, { key: 'Home' });
  expect(tooltip()).toContain('Age band: 5 and overSex: Female');
});
