import type { IndicatorStatus } from '@fphd/utils/indicator-status';
import { renderMermaidSVG } from 'beautiful-mermaid';

import { workflowMermaid } from './workflow-diagram.ts';

/**
 * The committed SVG images of the workflow diagrams, which the publisher guidance imports so the
 * web app's build serves them.
 */
export const DIAGRAM_SVG_FILES = {
  new: new URL('../../indicator-workflow-new.svg', import.meta.url),
  live: new URL('../../indicator-workflow-update.svg', import.meta.url),
} as const satisfies Readonly<Record<IndicatorStatus, URL>>;

/** Each diagram's title, which names it when the image is opened on its own. */
const TITLES = {
  new: 'How a new indicator moves from a draft to publication, and who moves it',
  live: 'How an update to a live indicator moves to publication, and who moves it',
} as const satisfies Readonly<Record<IndicatorStatus, string>>;

/** The GOV.UK colours the diagram is drawn in. */
const COLOURS = {
  bg: '#ffffff',
  fg: '#0b0c0c',
  line: '#505a5f',
  accent: '#0b0c0c',
  muted: '#505a5f',
  surface: '#f3f2f1',
  border: '#b1b4b6',
};

/**
 * The colour each CSS variable in the rendered SVG stands for. The renderer derives the variables
 * starting with `--_` from the others in a style block, which this replaces with these colours.
 */
const VARIABLES: Readonly<Record<string, string>> = {
  '--bg': COLOURS.bg,
  '--fg': COLOURS.fg,
  '--_text': COLOURS.fg,
  '--_text-sec': COLOURS.muted,
  '--_text-muted': COLOURS.muted,
  '--_text-faint': COLOURS.muted,
  '--_line': COLOURS.line,
  '--_arrow': COLOURS.accent,
  '--_node-fill': COLOURS.surface,
  '--_node-stroke': COLOURS.border,
  '--_group-fill': COLOURS.bg,
  '--_group-hdr': COLOURS.surface,
  '--_inner-stroke': COLOURS.border,
  '--_key-badge': COLOURS.surface,
};

/**
 * The font the diagram's text is drawn in. An SVG shown as an image cannot load the page's fonts,
 * so it uses the font GOV.UK pages fall back to.
 */
const FONT = 'arial, sans-serif';

/**
 * The rendered SVG with its styling written as plain attributes. The renderer styles the SVG with a
 * style block, a style attribute and CSS variables, and imports its font from Google Fonts. The web
 * app serves the SVG under a content security policy that blocks inline styles, so this removes
 * them, writes each variable's colour in its place and sets the font on the root element. It adds
 * the title too, which the renderer leaves out.
 */
function withPlainAttributes(svg: string, title: string): string {
  return svg
    .replace(/<style>[\s\S]*?<\/style>\n?/, '')
    .replace(
      /^<svg ([^>]*?) style="[^"]*">/,
      `<svg $1 font-family="${FONT}">\n<title>${title}</title>`,
    )
    .replaceAll(/var\((--[\w-]+)\)/g, (_, name: string) => {
      const colour = VARIABLES[name];
      if (colour === undefined) throw new Error(`no colour for the CSS variable ${name}`);
      return colour;
    });
}

/** The workflow diagram for a new indicator or an update, as an SVG image for the guidance. */
export function workflowDiagramSvg(indicatorStatus: IndicatorStatus): string {
  const svg = renderMermaidSVG(workflowMermaid(indicatorStatus), {
    ...COLOURS,
    transparent: true,
    nodeSpacing: 40,
    layerSpacing: 60,
  });
  return withPlainAttributes(svg, TITLES[indicatorStatus]);
}
