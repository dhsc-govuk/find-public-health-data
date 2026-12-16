import { describe, expect, it } from 'vitest';

import {
  INDICATOR_ID,
  migrationFixture,
  SOURCE_ID,
  VERSION_COLUMNS,
  VERSION_ID,
  VERSION_ROW,
} from './data-migration.testing.ts';
import { applyDataMigration, type DataMigrationProgress } from './data-migration.ts';
import { dataMigrationTestDb, MIGRATED, PUBLISHER, version } from './data-migration-db.testing.ts';
import { mapLegacySources } from './legacy-sources.ts';

const db = dataMigrationTestDb();
const { apply, baseline, sourceCount, assertRolledBack } = db;

describe('applyDataMigration', () => {
  it('names unknown topic and classification IDs in relationship errors', async () => {
    await baseline();
    await expect(
      apply({ relationships: { indicatorTopics: [{ fingertipsId: 108, topicId: SOURCE_ID }] } }),
    ).rejects.toThrow(`unknown topics: ${SOURCE_ID}`);
    await expect(
      apply({
        relationships: {
          indicatorClassifications: [{ fingertipsId: 108, classificationId: SOURCE_ID }],
        },
      }),
    ).rejects.toThrow(`unknown classifications: ${SOURCE_ID}`);
    await assertRolledBack();
  });
  it.each([
    { indicators: [], error: 'published indicators absent from coverage: 108' },
    { indicators: [108, 109], error: 'declared indicators without a published version: 109' },
  ])(
    'names mismatched indicator coverage and rolls back: $error',
    async ({ indicators, error }) => {
      await baseline();
      await expect(apply({ relationships: { indicators, indicatorTopics: [] } })).rejects.toThrow(
        error,
      );
      await assertRolledBack();
    },
  );
  it('maps source CI method names to core UUIDs', async () => {
    await baseline();
    const row = [...VERSION_ROW];
    row[8] = SOURCE_ID;
    await apply({
      upserts: {
        indicator_version: { columns: VERSION_COLUMNS, rows: [row] },
        ci_method: {
          columns: ['id', 'name', 'description'],
          rows: [[SOURCE_ID, 'Normal approximation', null]],
        },
      },
    });
    const [loaded] = await db.sql<{ name: string }[]>`
      SELECT c.name FROM indicator_version v JOIN ci_method c ON c.id = v.ci_method_id WHERE v.id = ${VERSION_ID}
    `;
    expect(loaded?.name).toBe('Wald normal approximation');
  });
  it.each([
    {
      table: 'ci_method',
      column: 8,
      rows: [[SOURCE_ID, 'A method nobody has heard of', null]],
      error: 'No core ci_method for: A method nobody has heard of',
    },
    {
      table: 'comparator_method',
      column: 9,
      rows: [[SOURCE_ID, 'Deciles']],
      error: 'No core comparator_method for: Deciles',
    },
  ])(
    'refuses a $table the service does not list and rolls back',
    async ({ table, column, rows, error }) => {
      await baseline();
      const row = [...VERSION_ROW];
      row[column] = SOURCE_ID;
      await expect(
        apply({
          upserts: {
            indicator_version: { columns: VERSION_COLUMNS, rows: [row] },
            [table]: {
              columns: table === 'ci_method' ? ['id', 'name', 'description'] : ['id', 'name'],
              rows,
            },
          },
        }),
      ).rejects.toThrow(error);
      await assertRolledBack();
    },
  );
  it('refuses a numerator or denominator source the legacy source map does not name', async () => {
    await baseline();
    await expect(
      apply({
        upserts: {
          indicator_version: version([SOURCE_ID, null]),
          numerator_denominator_source: {
            columns: ['id', 'name', 'url'],
            rows: [[SOURCE_ID, 'A source nobody has mapped', null]],
          },
        },
      }),
    ).rejects.toThrow('No mapping for the sources A source nobody has mapped');
    await assertRolledBack();
  });
  it('refuses a legacy source mapped to a provider the core data does not hold', async () => {
    // A migration reads the committed map, which a unit test keeps to pairs the core data
    // holds, so this gives mapLegacySources a map of its own.
    const map = { 'Mapped elsewhere': [{ provider: 'A provider nobody lists', source: null }] };
    await expect(
      db.sql.begin((tx) =>
        mapLegacySources(tx, [{ id: SOURCE_ID, name: 'Mapped elsewhere' }], map),
      ),
    ).rejects.toThrow('names A provider nobody lists, which the core data does not hold');
  });
  it.each(['baseline', 'increment'] as const)(
    '%s imports reject unmapped sources before loading observations',
    async (kind) => {
      if (kind === 'increment') await baseline();
      const { manifest, sha256 } = await migrationFixture(db.sql, db.directory, db.topicId, {
        baseline: kind === 'baseline',
        upserts: {
          indicator_version: version([SOURCE_ID, null]),
          numerator_denominator_source: {
            columns: ['id', 'name', 'url'],
            rows: [[SOURCE_ID, 'Unknown source', null]],
          },
        },
      });
      const progress: DataMigrationProgress[] = [];
      await expect(
        db.sql.begin((tx) =>
          applyDataMigration(tx, db.directory, manifest, sha256, (event) => progress.push(event)),
        ),
      ).rejects.toThrow('No mapping for the sources Unknown source');
      expect(
        progress.some(({ table, phase }) => table === 'observation' && phase !== 'delete'),
      ).toBe(false);
      const [counts] = await db.sql<{ versions: number; migrations: number }[]>`
        SELECT count(*)::int AS versions,
          (SELECT count(*)::int FROM data_migration) AS migrations
        FROM indicator_version
      `;
      const expected = kind === 'baseline' ? 0 : 1;
      expect(counts).toEqual({ versions: expected, migrations: expected });
    },
  );
  it('leaves sources of unchanged versions intact', async () => {
    await baseline({
      upserts: {
        indicator_version: version([SOURCE_ID, null]),
        numerator_denominator_source: {
          columns: ['id', 'name', 'url'],
          rows: [[SOURCE_ID, 'Care Quality Commission (CQC), Care directory', null]],
        },
      },
    });
    await apply();
    expect(await sourceCount()).toBe(1);
  });
  it.each([null, 'Not applicable (N/A)'])(
    'removes obsolete numerator and denominator sources for %s',
    async (name) => {
      await baseline({
        upserts: {
          indicator_version: version([SOURCE_ID, SOURCE_ID]),
          numerator_denominator_source: {
            columns: ['id', 'name', 'url'],
            rows: [[SOURCE_ID, 'Care Quality Commission (CQC), Care directory', null]],
          },
        },
      });
      expect(await sourceCount()).toBe(2);
      await apply({
        upserts: {
          indicator_version: version(name === null ? [null, null] : [SOURCE_ID, SOURCE_ID]),
          numerator_denominator_source: {
            columns: ['id', 'name', 'url'],
            rows: name === null ? [] : [[SOURCE_ID, name, null]],
          },
        },
      });
      expect(await sourceCount()).toBe(0);
    },
  );
  describe('indicator format and sources', () => {
    const CARE_DIRECTORY = 'Care Quality Commission (CQC), Care directory';

    /** The fixture's version with Fingertips' definitions, disclosure control and sources. */
    function fingertipsVersion({
      numerator = null,
      denominator = null,
      disclosure = [null, null],
      sources = [null, null],
    }: {
      numerator?: string | null;
      denominator?: string | null;
      disclosure?: [string | null, string | null];
      sources?: [string | null, string | null];
    }) {
      const columns = [...VERSION_COLUMNS, 'numerator_definition', 'denominator_definition'];
      const row = [...VERSION_ROW, numerator, denominator];
      row[columns.indexOf('disclosure_control')] = disclosure[0];
      row[columns.indexOf('disclosure_control_detail')] = disclosure[1];
      row[columns.indexOf('numerator_source_id')] = sources[0];
      row[columns.indexOf('denominator_source_id')] = sources[1];
      return {
        indicator_version: { columns, rows: [row] },
        numerator_denominator_source: {
          columns: ['id', 'name', 'url'],
          rows: [[SOURCE_ID, CARE_DIRECTORY, null]],
        },
      };
    }

    async function imported() {
      const [answers] = await db.sql<Record<string, unknown>[]>`
        SELECT has_numerator_denominator AS "hasNumeratorDenominator",
          numerator_definition AS "numeratorDefinition",
          numerator_disclosure_control AS "numeratorDisclosureControl",
          numerator_disclosure_control_detail AS "numeratorDisclosureControlDetail",
          denominator_definition AS "denominatorDefinition",
          denominator_disclosure_control AS "denominatorDisclosureControl"
        FROM indicator_version WHERE id = ${VERSION_ID}
      `;
      const dataValues = await db.sql`
        SELECT position, definition, disclosure_control AS "disclosureControl",
          disclosure_control_detail AS "disclosureControlDetail"
        FROM indicator_version_data_value WHERE indicator_version_id = ${VERSION_ID}
      `;
      const sources = await db.sql`
        SELECT part, data_value_position AS "dataValuePosition"
        FROM indicator_version_source WHERE indicator_version_id = ${VERSION_ID}
        ORDER BY part
      `;
      return { answers, dataValues: [...dataValues], sources: [...sources] };
    }

    it('gives a numerator and denominator the disclosure control, on the numerator alone', async () => {
      await baseline({
        upserts: fingertipsVersion({
          numerator: 'Deaths',
          denominator: 'Population',
          disclosure: ['yes', 'Counts under 5 suppressed'],
          sources: [SOURCE_ID, SOURCE_ID],
        }),
      });

      expect(await imported()).toEqual({
        answers: {
          hasNumeratorDenominator: true,
          numeratorDefinition: 'Deaths',
          numeratorDisclosureControl: 'yes',
          numeratorDisclosureControlDetail: 'Counts under 5 suppressed',
          denominatorDefinition: 'Population',
          denominatorDisclosureControl: null,
        },
        dataValues: [],
        sources: [
          { part: 'denominator', dataValuePosition: null },
          { part: 'numerator', dataValuePosition: null },
        ],
      });
    });

    it('makes the one side of a version without the other its single data value', async () => {
      await baseline({
        upserts: fingertipsVersion({
          denominator: 'Population',
          disclosure: ['no', null],
          sources: [null, SOURCE_ID],
        }),
      });

      expect(await imported()).toEqual({
        answers: {
          hasNumeratorDenominator: false,
          numeratorDefinition: null,
          numeratorDisclosureControl: null,
          numeratorDisclosureControlDetail: null,
          denominatorDefinition: null,
          denominatorDisclosureControl: null,
        },
        dataValues: [
          {
            position: 0,
            definition: 'Population',
            disclosureControl: 'not-applicable',
            disclosureControlDetail: null,
          },
        ],
        sources: [{ part: 'data-value', dataValuePosition: 0 }],
      });
    });

    it('counts a blank definition as no side', async () => {
      await baseline({
        upserts: fingertipsVersion({
          numerator: 'Deaths',
          denominator: ' ',
          sources: [SOURCE_ID, null],
        }),
      });

      expect(await imported()).toMatchObject({
        answers: { hasNumeratorDenominator: false },
        dataValues: [{ position: 0, definition: 'Deaths' }],
        sources: [{ part: 'data-value', dataValuePosition: 0 }],
      });
    });

    it('reads a blank disclosure control answer as unanswered', async () => {
      await baseline({
        upserts: fingertipsVersion({
          numerator: 'Deaths',
          denominator: 'Population',
          disclosure: [' ', ' '],
          sources: [SOURCE_ID, SOURCE_ID],
        }),
      });

      expect(await imported()).toMatchObject({
        answers: {
          hasNumeratorDenominator: true,
          numeratorDisclosureControl: null,
          numeratorDisclosureControlDetail: null,
        },
      });
    });

    it('leaves the question unanswered for a version with neither', async () => {
      await baseline({ upserts: fingertipsVersion({ disclosure: ['yes', 'Suppressed'] }) });

      expect(await imported()).toMatchObject({
        answers: { hasNumeratorDenominator: null, numeratorDisclosureControl: null },
        dataValues: [],
        sources: [],
      });
    });

    it('replaces the data value when an increment gives the version both sides', async () => {
      await baseline({
        upserts: fingertipsVersion({ numerator: 'Deaths', sources: [SOURCE_ID, null] }),
      });
      await apply({
        upserts: fingertipsVersion({
          numerator: 'Deaths',
          denominator: 'Population',
          sources: [SOURCE_ID, SOURCE_ID],
        }),
      });

      expect(await imported()).toMatchObject({
        answers: { hasNumeratorDenominator: true },
        dataValues: [],
        sources: [
          { part: 'denominator', dataValuePosition: null },
          { part: 'numerator', dataValuePosition: null },
        ],
      });
    });
  });

  it('shrinks source mappings and reads a reordered legacy source header by name', async () => {
    await baseline({
      upserts: {
        indicator_version: version([SOURCE_ID, null]),
        numerator_denominator_source: {
          columns: ['name', 'url', 'id'],
          rows: [
            [
              'Ministry of Housing, Communities and Local Government (MHCLG), Homelessness statistics and Department for Energy Security and Net Zero (DESNZ), Fuel poverty statistics',
              null,
              SOURCE_ID,
            ],
          ],
        },
      },
    });
    expect(await sourceCount()).toBe(2);
    await apply({
      upserts: {
        indicator_version: version([SOURCE_ID, null]),
        numerator_denominator_source: {
          columns: ['name', 'id', 'url'],
          rows: [['Care Quality Commission (CQC), Care directory', SOURCE_ID, null]],
        },
      },
    });
    expect(await sourceCount()).toBe(1);
    const [provider] = await db.sql<{ name: string }[]>`
      SELECT p.name FROM indicator_version_source s JOIN data_provider p ON p.id = s.provider_id WHERE s.indicator_version_id = ${VERSION_ID}
    `;
    expect(provider?.name).toBe('Care Quality Commission (CQC)');
  });
  it('preserves historical topics, classifications and answers', async () => {
    await baseline();
    const preserved = await db.sql<{ id: string }[]>`
      INSERT INTO indicator_version (indicator_id, status, published_at, name, slug, created_by, updated_by, has_framework)
      VALUES (${INDICATOR_ID}, 'published', '2025-01-01', 'History', 'test-indicator', ${PUBLISHER}, ${PUBLISHER}, true)
      RETURNING id
    `;
    for (const { id } of preserved) {
      await db.sql`INSERT INTO indicator_version_topic (indicator_version_id, topic_id) VALUES (${id}, ${db.topicId})`;
      await db.sql`INSERT INTO indicator_version_classification (indicator_version_id, classification_id) VALUES (${id}, ${db.frameworkId})`;
    }
    await apply({ upserts: { indicator_version: version() } });
    const rows = await db.sql<
      { status: string; topics: number; classifications: number; hasFramework: boolean }[]
    >`
      SELECT v.status, v.has_framework AS "hasFramework",
        (SELECT count(*)::int FROM indicator_version_topic t WHERE t.indicator_version_id = v.id) AS topics,
        (SELECT count(*)::int FROM indicator_version_classification c WHERE c.indicator_version_id = v.id) AS classifications
      FROM indicator_version v WHERE v.id IN ${db.sql(preserved.map(({ id }) => id))} ORDER BY status
    `;
    expect(rows).toEqual([
      { status: 'published', hasFramework: true, topics: 1, classifications: 1 },
    ]);
  });
  it('refuses source indicators with no published version or reviewed topic coverage', async () => {
    await baseline();
    await expect(
      apply({ upserts: { indicator: { columns: ['id', 'short_id'], rows: [[SOURCE_ID, 109]] } } }),
    ).rejects.toThrow('source indicators are missing from reviewed relationship coverage: 109');
    await assertRolledBack();
  });
  it('clears removed classification answers and retains answers backed by assignments', async () => {
    await baseline({
      relationships: {
        indicatorClassifications: [
          { fingertipsId: 108, classificationId: db.frameworkId },
          { fingertipsId: 108, classificationId: db.lifeStageId },
        ],
      },
    });
    await apply({
      relationships: {
        indicatorClassifications: [{ fingertipsId: 108, classificationId: db.lifeStageId }],
      },
    });
    const [row] = await db.sql<{ framework: boolean | null; lifeStage: boolean | null }[]>`
      SELECT has_framework AS framework, has_life_stage AS "lifeStage" FROM indicator_version WHERE id = ${VERSION_ID}
    `;
    expect(row).toEqual({ framework: false, lifeStage: true });
    await apply({
      predecessor: 'increment-2',
      migrationId: 'increment-3',
      cutoffAt: '2026-09-23T10:00:00Z',
    });
    const [removed] = await db.sql<
      { lifeStage: boolean | null }[]
    >`SELECT has_life_stage AS "lifeStage" FROM indicator_version WHERE id = ${VERSION_ID}`;
    expect(removed?.lifeStage).toBe(false);
  });
  it('retains explicit negative classification answers', async () => {
    await baseline();
    await db.sql`UPDATE indicator_version SET has_framework = false, has_life_stage = false WHERE id = ${VERSION_ID}`;
    await apply();
    const [row] = await db.sql<{ framework: boolean; lifeStage: boolean }[]>`
      SELECT has_framework AS framework, has_life_stage AS "lifeStage" FROM indicator_version WHERE id = ${VERSION_ID}
    `;
    expect(row).toEqual({ framework: false, lifeStage: false });
  });
  it('refuses missing topics and rolls back source edits, relationships and the ledger', async () => {
    await baseline();
    const [history] = await db.sql<{ id: string }[]>`
      INSERT INTO indicator_version (indicator_id, status, published_at, name, slug, created_by, updated_by)
      VALUES (${INDICATOR_ID}, 'published', '2025-01-01', 'History', 'test-indicator', ${MIGRATED}, ${MIGRATED}) RETURNING id
    `;
    if (!history) throw new Error('Missing published history version');
    await db.sql`INSERT INTO indicator_version_topic (indicator_version_id, topic_id) VALUES (${history.id}, ${db.topicId})`;
    const row = [...VERSION_ROW];
    row[4] = 'Changed name';
    await expect(
      apply({
        migrationId: 'refused-increment',
        relationships: { indicatorTopics: [] },
        upserts: { indicator_version: { columns: VERSION_COLUMNS, rows: [row] } },
      }),
    ).rejects.toThrow('Migrated indicators have no topic: 108 (Changed name)');
    await assertRolledBack();
  });
});
