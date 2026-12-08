import { writeFile } from 'node:fs/promises';

import { DIAGRAM_FILE, indicatorWorkflowDiagram } from './indicator-workflow-diagram.ts';

await writeFile(DIAGRAM_FILE, indicatorWorkflowDiagram());
