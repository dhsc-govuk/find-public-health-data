import { readFile } from 'node:fs/promises';

import { INDICATOR_STATUSES } from '@fphd/utils/indicator-status';
import { describe, expect, it } from 'vitest';

import { workflowDiagram } from './workflow-diagram.ts';
import { DIAGRAM_SVG_FILES, workflowDiagramSvg } from './workflow-diagram-svg.ts';

/** The top edge of each box and point in the SVG, by its Mermaid id. */
function topsOf(svg: string): Map<string, number> {
  const shapes = svg.matchAll(
    /data-id="([^"]+)"[^>]*>\s*<(?:rect[^>]*?\sy|circle[^>]*?\scy)="([\d.]+)"/g,
  );
  return new Map([...shapes].map(([, id, top]) => [id ?? '', Number(top)]));
}

describe.each(INDICATOR_STATUSES)('the %s workflow diagram SVG', (indicatorStatus) => {
  const svg = workflowDiagramSvg(indicatorStatus);

  it('matches the committed SVG file', async () => {
    expect(
      await readFile(DIAGRAM_SVG_FILES[indicatorStatus], 'utf8'),
      'Run `pnpm --filter @fphd/internal-web-features workflow-diagram` and commit the result',
    ).toBe(svg);
  });

  it('is an SVG with its font set on the root element, then its title', () => {
    expect(svg).toMatch(
      /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" [^>]*font-family="[^"]+">\n<title>How an? /,
    );
  });

  it('has no inline styles, which the content security policy blocks', () => {
    expect(svg).not.toContain('<style');
    expect(svg).not.toMatch(/\sstyle=/);
    expect(svg).not.toContain('var(');
  });

  it('reads from top to bottom, with the start above every box and the first box above the rest', () => {
    const tops = topsOf(svg);
    const { start } = workflowDiagram(indicatorStatus);
    const startPoint = tops.get('_start');
    const firstBox = tops.get(start);
    const others = [...tops].filter(([id]) => id !== '_start' && id !== start);

    expect(startPoint).toBeDefined();
    expect(firstBox).toBeDefined();
    expect(others).not.toEqual([]);
    for (const [id, top] of others) {
      expect(top, `${id} is drawn above the first box`).toBeGreaterThan(firstBox ?? Infinity);
    }
    expect(firstBox).toBeGreaterThan(startPoint ?? Infinity);
  });

  it('loads nothing from another site', () => {
    expect(svg.replace('xmlns="http://www.w3.org/2000/svg"', '')).not.toMatch(/https?:/);
  });
});
