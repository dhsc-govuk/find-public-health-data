import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  assertCompleteTableSet,
  assertMigrationFileNames,
  baselineManifestSchema,
} from './data-migration-manifest.ts';
import { sha256 } from './sha256.ts';

const seedDir = fileURLToPath(new URL('../data/seed/', import.meta.url));
const manifest = baselineManifestSchema.parse(
  JSON.parse(readFileSync(join(seedDir, 'manifest.json'), 'utf8')),
);

// The importer checks row counts as it loads, but trusts each file to be the one the manifest
// describes. A seed file edited or reformatted by hand fails here rather than loading quietly.
describe('the committed seed package', () => {
  it('is a complete baseline applied under the seed ledger id', () => {
    expect(manifest.migration_id).toBe('seed');
    expect(manifest.kind).toBe('baseline');
    assertCompleteTableSet(manifest.tables);
    assertMigrationFileNames(manifest);
  });

  it.each([
    ...Object.values(manifest.tables).map(({ file, bytes, sha256 }) => ({ file, bytes, sha256 })),
    manifest.relationships,
  ])('has the bytes the manifest records for $file', async ({ file, bytes, sha256: digest }) => {
    const path = join(seedDir, file);
    expect(statSync(path).size).toBe(bytes);
    expect(await sha256(path)).toBe(digest);
  });
});
