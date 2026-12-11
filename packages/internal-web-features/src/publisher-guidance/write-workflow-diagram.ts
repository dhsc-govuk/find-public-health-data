import { writeFile } from 'node:fs/promises';

import { INDICATOR_STATUSES } from '@fphd/utils/indicator-status';

import { DIAGRAM_FILE, workflowDiagramMarkdown } from './workflow-diagram.ts';
import { DIAGRAM_SVG_FILES, workflowDiagramSvg } from './workflow-diagram-svg.ts';

await writeFile(DIAGRAM_FILE, workflowDiagramMarkdown());
for (const indicatorStatus of INDICATOR_STATUSES) {
  await writeFile(DIAGRAM_SVG_FILES[indicatorStatus], workflowDiagramSvg(indicatorStatus));
}
