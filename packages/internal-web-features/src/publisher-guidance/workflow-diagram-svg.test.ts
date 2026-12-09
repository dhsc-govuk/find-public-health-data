import { readFile } from 'node:fs/promises';

import { INDICATOR_STATUSES } from '@fphd/utils/indicator-status';
import { describe, expect, it } from 'vitest';

import { DIAGRAM_SVG_FILES, workflowDiagramSvg } from './workflow-diagram-svg.ts';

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

  it('loads nothing from another site', () => {
    expect(svg.replace('xmlns="http://www.w3.org/2000/svg"', '')).not.toMatch(/https?:/);
  });
});
