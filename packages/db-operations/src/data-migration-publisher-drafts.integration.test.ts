import { schema } from '@fphd/db';
import { describe, expect, it } from 'vitest';

import {
  INDICATOR_ID,
  SOURCE_ID,
  VERSION_COLUMNS,
  VERSION_ID,
  VERSION_ROW,
} from './data-migration.testing.ts';
import {
  batch,
  dataMigrationTestDb,
  MIGRATED,
  PUBLISHER,
  versionWithBatch,
} from './data-migration-db.testing.ts';

const { IMPORTED_INDICATOR_TEAM_ID } = schema;

const db = dataMigrationTestDb();
const { apply, baseline, assertRolledBack } = db;

const OTHER_INDICATOR_ID = 'eeeeeeee-eeee-7eee-eeee-eeeeeeeeeeee';
const OTHER_VERSION_ID = '22222222-2222-7222-2222-222222222222';
const OTHER_ROW = [OTHER_VERSION_ID, OTHER_INDICATOR_ID, ...VERSION_ROW.slice(2)];
OTHER_ROW[4] = 'Other indicator';
OTHER_ROW[5] = 'other-indicator';

function renamed(row: typeof VERSION_ROW, name: string) {
  return row.map((cell, index) => (index === 4 ? name : cell));
}

async function nameOf(versionId: string) {
  const [row] = await db.sql<
    { name: string }[]
  >`SELECT name FROM indicator_version WHERE id = ${versionId}`;
  return row?.name;
}

const OBSERVATION_ID = '55555555-5555-7555-8555-555555555555';
const ENGLAND_PACKAGE_ID = '44444444-4444-7444-8444-444444444444';
const REPLACEMENT_ID = '66666666-6666-7666-8666-666666666666';
const OTHER_BATCH_ID = '77777777-7777-7777-8777-777777777777';
const BOTH_INDICATORS = [108, 109];

function bothCovered() {
  return {
    relationships: {
      indicators: BOTH_INDICATORS,
      indicatorTopics: BOTH_INDICATORS.map((fingertipsId) => ({
        topicId: db.topicId,
        fingertipsId,
      })),
    },
  };
}

function newObservation() {
  return {
    columns: [
      'id',
      'indicator_id',
      'area_id',
      'upload_batch_id',
      'from_date',
      'to_date',
      'value',
      'dimension_key',
      'created_by',
    ],
    rows: [
      [
        OBSERVATION_ID,
        INDICATOR_ID,
        ENGLAND_PACKAGE_ID,
        SOURCE_ID,
        '2025-01-01',
        '2025-12-31',
        10,
        '',
        'pholio-migration',
      ],
    ],
  };
}

/** Checks the baseline's indicator is as it was, though the increment was applied. */
async function assertIndicatorKept() {
  const [row] = await db.sql<{ name: string; migrations: number; topics: number }[]>`
    SELECT v.name, (SELECT count(*)::int FROM data_migration) AS migrations,
      (SELECT count(*)::int FROM indicator_version_topic WHERE indicator_version_id = v.id) AS topics
    FROM indicator_version v WHERE id = ${VERSION_ID}
  `;
  expect(row).toEqual({ name: 'Test indicator', migrations: 2, topics: 1 });
}

describe('applyDataMigration', () => {
  it.each(['draft', 'publication', 'edit'])(
    'holds an indicator with a publisher %s as it is and keeps its assignments',
    async (kind) => {
      await baseline();
      const [otherTopic] = await db.sql<
        { id: string }[]
      >`SELECT id FROM topic WHERE id <> ${db.topicId} LIMIT 1`;
      if (!otherTopic) throw new Error('Missing second core topic');
      let versionId = VERSION_ID;
      if (kind === 'edit') {
        await db.sql`UPDATE indicator_version SET updated_by = ${PUBLISHER}, has_framework = true WHERE id = ${VERSION_ID}`;
        await db.sql`DELETE FROM indicator_version_topic WHERE indicator_version_id = ${VERSION_ID}`;
      } else {
        const [created] = await db.sql<{ id: string }[]>`
          INSERT INTO indicator_version (indicator_id, status, published_at, name, slug, created_by, updated_by, has_framework)
          VALUES (${INDICATOR_ID}, ${kind === 'draft' ? 'draft' : 'published'},
            ${kind === 'draft' ? null : '2026-10-01'}, 'Publisher work', 'test-indicator', ${PUBLISHER}, ${PUBLISHER}, true)
          RETURNING id
        `;
        if (!created) throw new Error('Missing publisher version');
        versionId = created.id;
      }
      await db.sql`INSERT INTO indicator_version_topic (indicator_version_id, topic_id) VALUES (${versionId}, ${otherTopic.id})`;
      await db.sql`INSERT INTO indicator_version_classification (indicator_version_id, classification_id) VALUES (${versionId}, ${db.frameworkId})`;
      const row = [...VERSION_ROW];
      row[4] = 'Source correction';
      const result = await apply({
        upserts: { indicator_version: { columns: VERSION_COLUMNS, rows: [row] } },
      });
      expect(result.heldIndicators).toEqual([108]);
      expect(result.changes.indicator_version).toEqual({ upserts: 0, deletes: 0 });
      expect(
        await db.sql`SELECT topic_id FROM indicator_version_topic WHERE indicator_version_id = ${versionId}`,
      ).toEqual([{ topic_id: otherTopic.id }]);
      expect(
        await db.sql`SELECT has_framework FROM indicator_version WHERE id = ${versionId}`,
      ).toEqual([{ has_framework: true }]);
      expect(
        await db.sql`SELECT classification_id FROM indicator_version_classification WHERE indicator_version_id = ${versionId}`,
      ).toEqual([{ classification_id: db.frameworkId }]);
      expect(await db.sql`SELECT name FROM indicator_version WHERE id = ${VERSION_ID}`).toEqual([
        { name: 'Test indicator' },
      ]);
      expect(await db.sql`SELECT count(*)::int AS count FROM data_migration`).toEqual([
        { count: 2 },
      ]);
    },
  );
  it('retains FPHD-only publications and their assignments outside migration coverage', async () => {
    await baseline();
    const [identity] = await db.sql<
      { id: string }[]
    >`INSERT INTO indicator (team_id) VALUES (${IMPORTED_INDICATOR_TEAM_ID}) RETURNING id`;
    if (!identity) throw new Error('Missing publisher indicator');
    const [publication] = await db.sql<{ id: string }[]>`
      INSERT INTO indicator_version (indicator_id, status, published_at, name, slug, created_by, updated_by, has_framework)
      VALUES (${identity.id}, 'published', '2026-10-01', 'FPHD only', 'fphd-only', ${PUBLISHER}, ${PUBLISHER}, true) RETURNING id
    `;
    if (!publication) throw new Error('Missing publisher publication');
    await db.sql`INSERT INTO indicator_version_topic (indicator_version_id, topic_id) VALUES (${publication.id}, ${db.topicId})`;
    await db.sql`INSERT INTO indicator_version_classification (indicator_version_id, classification_id) VALUES (${publication.id}, ${db.frameworkId})`;
    await apply();
    expect(
      await db.sql`SELECT has_framework FROM indicator_version WHERE id = ${publication.id}`,
    ).toEqual([{ has_framework: true }]);
    expect(
      await db.sql`SELECT topic_id FROM indicator_version_topic WHERE indicator_version_id = ${publication.id}`,
    ).toEqual([{ topic_id: db.topicId }]);
    expect(
      await db.sql`SELECT classification_id FROM indicator_version_classification WHERE indicator_version_id = ${publication.id}`,
    ).toEqual([{ classification_id: db.frameworkId }]);
    expect(await db.sql`SELECT count(*)::int AS count FROM published.indicator`).toEqual([
      { count: 2 },
    ]);
  });
  it.each([
    ['migrated', MIGRATED],
    ['publisher', PUBLISHER],
  ])('never moves an existing %s version to another indicator', async (_kind, actor) => {
    await baseline();
    const [identity] = await db.sql<{ id: string }[]>`
        INSERT INTO indicator (short_id, team_id) VALUES (109, ${IMPORTED_INDICATOR_TEAM_ID}) RETURNING id
      `;
    if (!identity) throw new Error('Missing other indicator');
    await db.sql`
        INSERT INTO indicator_version (id, indicator_id, status, published_at, name, slug, created_by, updated_by)
        VALUES (${SOURCE_ID}, ${identity.id}, 'published', '2026-01-01', 'Other indicator', 'other-indicator', ${actor}, ${actor})
      `;
    await db.sql`INSERT INTO indicator_version_topic (indicator_version_id, topic_id) VALUES (${SOURCE_ID}, ${db.topicId})`;
    const row = [...VERSION_ROW];
    row[0] = SOURCE_ID;
    await expect(
      apply({
        upserts: { indicator_version: { columns: VERSION_COLUMNS, rows: [row] } },
        deletes: { indicator: [identity.id] },
      }),
    ).rejects.toThrow('would move indicator versions to another indicator');
    expect(
      await db.sql`SELECT indicator_id, name, created_by FROM indicator_version WHERE id = ${SOURCE_ID}`,
    ).toEqual([{ indicator_id: identity.id, name: 'Other indicator', created_by: actor }]);
    expect(
      await db.sql`SELECT topic_id FROM indicator_version_topic WHERE indicator_version_id = ${SOURCE_ID}`,
    ).toEqual([{ topic_id: db.topicId }]);
    expect(await db.sql`SELECT id FROM indicator WHERE id = ${identity.id}`).toEqual([
      { id: identity.id },
    ]);
    await assertRolledBack();
  });
  it('keeps an indicator the source withdrew while a publisher has a draft of it', async () => {
    await baseline();
    await db.sql`INSERT INTO indicator_version (indicator_id, name, slug, created_by, updated_by)
      VALUES (${INDICATOR_ID}, 'Publisher draft', 'test-indicator', ${PUBLISHER}, ${PUBLISHER})`;
    const result = await apply({
      deletes: { indicator: [INDICATOR_ID], indicator_version: [VERSION_ID] },
      relationships: { indicators: [], indicatorTopics: [] },
    });
    expect(result.heldIndicators).toEqual([108]);
    await assertIndicatorKept();
  });
  it('allows unrelated draft-only indicators without changing them', async () => {
    await baseline();
    const [identity] = await db.sql<
      { id: string }[]
    >`INSERT INTO indicator (team_id) VALUES (${IMPORTED_INDICATOR_TEAM_ID}) RETURNING id`;
    if (!identity) throw new Error('Missing draft-only indicator');
    const [draft] = await db.sql<{ id: string }[]>`
      INSERT INTO indicator_version (indicator_id, name, slug, created_by, updated_by)
      VALUES (${identity.id}, 'Publisher draft', 'publisher-draft', ${PUBLISHER}, ${PUBLISHER}) RETURNING id
    `;
    if (!draft) throw new Error('Missing publisher draft');
    await db.sql`INSERT INTO indicator_version_topic (indicator_version_id, topic_id) VALUES (${draft.id}, ${db.topicId})`;
    await apply();
    const [row] = await db.sql<{ name: string; topics: number }[]>`
      SELECT name, (SELECT count(*)::int FROM indicator_version_topic WHERE indicator_version_id = v.id) AS topics
      FROM indicator_version v WHERE id = ${draft.id}
    `;
    expect(row).toEqual({ name: 'Publisher draft', topics: 1 });
  });
  it('updates the other indicators while it holds one, and reports only that one', async () => {
    await baseline({
      ...bothCovered(),
      upserts: {
        indicator: {
          columns: ['short_id', 'id'],
          rows: [
            [108, INDICATOR_ID],
            [109, OTHER_INDICATOR_ID],
          ],
        },
        indicator_version: { columns: VERSION_COLUMNS, rows: [VERSION_ROW, OTHER_ROW] },
      },
    });
    await db.sql`INSERT INTO indicator_version (indicator_id, name, slug, created_by, updated_by)
      VALUES (${INDICATOR_ID}, 'Publisher draft', 'test-indicator', ${PUBLISHER}, ${PUBLISHER})`;

    const result = await apply({
      ...bothCovered(),
      upserts: {
        indicator_version: {
          columns: VERSION_COLUMNS,
          rows: [
            renamed(VERSION_ROW, 'Correction to 108'),
            renamed(OTHER_ROW, 'Correction to 109'),
          ],
        },
      },
    });

    expect(result.heldIndicators).toEqual([108]);
    expect(result.changes.indicator_version).toEqual({ upserts: 1, deletes: 0 });
    expect(await nameOf(VERSION_ID)).toBe('Test indicator');
    expect(await nameOf(OTHER_VERSION_ID)).toBe('Correction to 109');
  });

  it.each(['indicator_version', 'upload_batch', 'indicator_grouping'] as const)(
    'holds the removal of a %s row an earlier increment withheld',
    async (table) => {
      await baseline();
      await db.sql`INSERT INTO indicator_version (indicator_id, name, slug, created_by, updated_by)
      VALUES (${INDICATOR_ID}, 'Publisher draft', 'test-indicator', ${PUBLISHER}, ${PUBLISHER})`;
      const added = {
        indicator_version: {
          columns: VERSION_COLUMNS,
          rows: [[SOURCE_ID, ...VERSION_ROW.slice(1)]],
        },
        upload_batch: batch(SOURCE_ID),
        indicator_grouping: {
          columns: ['id', 'indicator_id', 'sex_id', 'age_id', 'year_range', 'period_kind'],
          rows: [[SOURCE_ID, INDICATOR_ID, null, null, 1, 'annual']],
        },
      };
      const first = await apply({ upserts: { [table]: added[table] } });
      expect(first.changes[table]).toEqual({ upserts: 0, deletes: 0 });

      const second = await apply({
        migrationId: 'increment-3',
        predecessor: 'increment-2',
        cutoffAt: '2026-09-23T10:00:00Z',
        deletes: { [table]: [SOURCE_ID] },
      });

      expect(second.applied).toBe(true);
      expect(second.changes[table]).toEqual({ upserts: 0, deletes: 0 });
    },
  );

  it('replaces an observation with one of another id for the same area, period and dimensions', async () => {
    const observations = newObservation();
    await baseline({
      upserts: {
        indicator_version: versionWithBatch(SOURCE_ID, '2026-01-01T00:00:00Z'),
        upload_batch: batch(SOURCE_ID),
        observation: observations,
      },
    });
    const replacement = observations.rows.map((row) =>
      row.map((cell, index) => (index === 0 ? REPLACEMENT_ID : index === 6 ? 20 : cell)),
    );

    await apply({
      upserts: { observation: { ...observations, rows: replacement } },
      deletes: { observation: [OBSERVATION_ID] },
    });

    expect(await db.sql`SELECT id, value FROM observation`).toEqual([
      { id: REPLACEMENT_ID, value: 20 },
    ]);
  });

  it('replaces a grouping with one of another id for the same settings', async () => {
    const grouping = (groupingId: string) => ({
      columns: ['id', 'indicator_id', 'sex_id', 'age_id', 'year_range', 'period_kind'],
      rows: [[groupingId, INDICATOR_ID, null, null, 1, 'annual']],
    });
    await baseline({ upserts: { indicator_grouping: grouping(SOURCE_ID) } });

    await apply({
      upserts: { indicator_grouping: grouping(REPLACEMENT_ID) },
      deletes: { indicator_grouping: [SOURCE_ID] },
    });

    expect(await db.sql`SELECT id FROM indicator_grouping`).toEqual([{ id: REPLACEMENT_ID }]);
  });

  it('gives another indicator an observation it withheld from the one it first came under', async () => {
    await baseline({
      ...bothCovered(),
      upserts: {
        indicator: {
          columns: ['short_id', 'id'],
          rows: [
            [108, INDICATOR_ID],
            [109, OTHER_INDICATOR_ID],
          ],
        },
        indicator_version: { columns: VERSION_COLUMNS, rows: [VERSION_ROW, OTHER_ROW] },
      },
    });
    await db.sql`INSERT INTO indicator_version (indicator_id, name, slug, created_by, updated_by)
      VALUES (${INDICATOR_ID}, 'Publisher draft', 'test-indicator', ${PUBLISHER}, ${PUBLISHER})`;
    const observations = newObservation();
    await apply({
      ...bothCovered(),
      upserts: { upload_batch: batch(SOURCE_ID), observation: observations },
    });
    const otherBatch = batch(OTHER_BATCH_ID);
    otherBatch.rows = otherBatch.rows.map((row) =>
      row.map((cell, index) =>
        index === 1 ? OTHER_INDICATOR_ID : index === 2 ? OTHER_VERSION_ID : cell,
      ),
    );
    const moved = observations.rows.map((row) =>
      row.map((cell, index) =>
        index === 1 ? OTHER_INDICATOR_ID : index === 3 ? OTHER_BATCH_ID : cell,
      ),
    );

    await apply({
      ...bothCovered(),
      migrationId: 'increment-3',
      predecessor: 'increment-2',
      cutoffAt: '2026-09-23T10:00:00Z',
      upserts: { upload_batch: otherBatch, observation: { ...observations, rows: moved } },
    });
    expect(await db.sql`SELECT id, indicator_id FROM observation`).toEqual([
      { id: OBSERVATION_ID, indicator_id: OTHER_INDICATOR_ID },
    ]);

    await apply({
      ...bothCovered(),
      migrationId: 'increment-4',
      predecessor: 'increment-3',
      cutoffAt: '2026-09-24T10:00:00Z',
      deletes: { observation: [OBSERVATION_ID] },
    });
    expect(await db.sql`SELECT id FROM observation`).toEqual([]);
  });

  it('keeps a data source the source dropped while a held indicator still names it', async () => {
    const sources = {
      columns: ['id', 'name'],
      rows: [[SOURCE_ID, 'Dropped source']],
    };
    const columns = [...VERSION_COLUMNS, 'data_source_id'];
    await baseline({
      upserts: {
        data_source: sources,
        indicator_version: { columns, rows: [[...VERSION_ROW, SOURCE_ID]] },
      },
    });
    await db.sql`INSERT INTO indicator_version (indicator_id, name, slug, created_by, updated_by)
      VALUES (${INDICATOR_ID}, 'Publisher draft', 'test-indicator', ${PUBLISHER}, ${PUBLISHER})`;

    const result = await apply({
      upserts: { indicator_version: { columns, rows: [[...VERSION_ROW, null]] } },
      deletes: { data_source: [SOURCE_ID] },
    });

    expect(result.heldIndicators).toEqual([108]);
    expect(result.changes.data_source).toEqual({ upserts: 0, deletes: 0 });
    expect(
      await db.sql`SELECT data_source_id FROM indicator_version WHERE id = ${VERSION_ID}`,
    ).toEqual([{ data_source_id: SOURCE_ID }]);
  });

  it('does not report an indicator with a draft when the source changed nothing in it', async () => {
    await baseline();
    await db.sql`INSERT INTO indicator_version (indicator_id, name, slug, created_by, updated_by)
      VALUES (${INDICATOR_ID}, 'Publisher draft', 'test-indicator', ${PUBLISHER}, ${PUBLISHER})`;
    expect((await apply()).heldIndicators).toEqual([]);
  });

  it('keeps holding an indicator that missed a change after its draft is discarded', async () => {
    await baseline({
      upserts: {
        indicator_version: versionWithBatch(SOURCE_ID, null),
        upload_batch: batch(SOURCE_ID),
      },
    });
    const [draft] = await db.sql<{ id: string }[]>`
      INSERT INTO indicator_version (indicator_id, name, slug, created_by, updated_by)
      VALUES (${INDICATOR_ID}, 'Publisher draft', 'test-indicator', ${PUBLISHER}, ${PUBLISHER}) RETURNING id
    `;
    if (!draft) throw new Error('Missing publisher draft');
    const observations = newObservation();
    const first = await apply({ upserts: { observation: observations } });
    expect(first.heldIndicators).toEqual([108]);
    expect(first.changes.observation).toEqual({ upserts: 0, deletes: 0 });

    await db.sql`DELETE FROM indicator_version WHERE id = ${draft.id}`;
    const second = await apply({
      migrationId: 'increment-3',
      predecessor: 'increment-2',
      cutoffAt: '2026-12-31T00:00:00Z',
      upserts: {
        indicator_version: {
          columns: VERSION_COLUMNS,
          rows: [renamed(VERSION_ROW, 'Later change')],
        },
      },
      deletes: { observation: [OBSERVATION_ID] },
    });

    expect(second.applied).toBe(true);
    expect(second.heldIndicators).toEqual([108]);
    expect(await nameOf(VERSION_ID)).toBe('Test indicator');
    expect(await db.sql`SELECT count(*)::int AS count FROM observation`).toEqual([{ count: 0 }]);
  });
});

// An approved draft and a scheduled one are both publisher work the package must not touch.
describe.each(['draft', 'scheduled'])('a publisher %s locked for review', (status) => {
  /** A locked unpublished version of the baseline's indicator, holding a topic the package never names. */
  async function lockedDraft(): Promise<{ draftId: string; draftTopicId: string }> {
    const [otherTopic] = await db.sql<
      { id: string }[]
    >`SELECT id FROM topic WHERE id <> ${db.topicId} LIMIT 1`;
    const [draft] = await db.sql<{ id: string }[]>`
      INSERT INTO indicator_version (indicator_id, status, name, slug, created_by, updated_by, is_locked)
      VALUES (${INDICATOR_ID}, ${status}, 'Submitted draft', 'test-indicator', ${PUBLISHER}, ${PUBLISHER}, true)
      RETURNING id
    `;
    if (!otherTopic || !draft) throw new Error('Missing locked draft fixture');
    await db.sql`INSERT INTO indicator_version_topic (indicator_version_id, topic_id) VALUES (${draft.id}, ${otherTopic.id})`;
    return { draftId: draft.id, draftTopicId: otherTopic.id };
  }

  async function topicsOf(versionId: string) {
    return db.sql`SELECT topic_id FROM indicator_version_topic WHERE indicator_version_id = ${versionId}`;
  }

  it('holds a version upsert, keeping the draft and its topics', async () => {
    await baseline();
    const { draftId, draftTopicId } = await lockedDraft();

    const result = await apply({
      upserts: {
        indicator_version: {
          columns: VERSION_COLUMNS,
          rows: [renamed(VERSION_ROW, 'Source correction')],
        },
      },
    });

    expect(result.heldIndicators).toEqual([108]);
    expect(await topicsOf(draftId)).toEqual([{ topic_id: draftTopicId }]);
    await assertIndicatorKept();
  });

  it('holds a batch upsert under the indicator', async () => {
    await baseline();
    await lockedDraft();

    const result = await apply({ upserts: { upload_batch: batch(SOURCE_ID) } });

    expect(result.heldIndicators).toEqual([108]);
    expect(await db.sql`SELECT count(*)::int AS count FROM upload_batch`).toEqual([{ count: 0 }]);
  });

  it('leaves the topics of the draft and its published version when relationships name the indicator', async () => {
    await baseline();
    const { draftId, draftTopicId } = await lockedDraft();

    await apply();

    expect(await topicsOf(draftId)).toEqual([{ topic_id: draftTopicId }]);
    await assertIndicatorKept();
  });

  it.each([
    ['its indicator', { indicator: [INDICATOR_ID], indicator_version: [VERSION_ID] }],
    ['its published version', { indicator_version: [VERSION_ID] }],
  ])('holds a withdrawal of %s', async (_, deletes) => {
    await baseline();
    await lockedDraft();

    const result = await apply({
      deletes,
      relationships: { indicators: [], indicatorTopics: [] },
    });

    expect(result.heldIndicators).toEqual([108]);
    await assertIndicatorKept();
  });
});
