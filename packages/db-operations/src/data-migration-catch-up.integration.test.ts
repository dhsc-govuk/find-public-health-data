import { describe, expect, it } from 'vitest';

import {
  INDICATOR_ID,
  type MigrationFixtureOptions,
  SOURCE_ID,
  VERSION_COLUMNS,
  VERSION_ID,
  VERSION_ROW,
} from './data-migration.testing.ts';
import { batch, dataMigrationTestDb, PUBLISHER } from './data-migration-db.testing.ts';

const db = dataMigrationTestDb();
const { apply, baseline, catchUp } = db;

const OTHER_INDICATOR_ID = 'eeeeeeee-eeee-7eee-eeee-eeeeeeeeeeee';
const OTHER_VERSION_ID = '22222222-2222-7222-2222-222222222222';
const ENGLAND = '44444444-4444-7444-8444-444444444444';
const NOTE_TYPE = '99999999-9999-7999-8999-999999999999';
const SEX = '98989898-9898-7898-8898-989898989898';
const MALE = '97979797-9797-7797-8797-979797979797';
const FIRST = '55555555-5555-7555-8555-555555555555';
const REPLACEMENT = '66666666-6666-7666-8666-666666666666';
const SHORT_LIVED = '77777777-7777-7777-8777-777777777777';
const UNCHANGED = '88888888-8888-7888-8888-888888888888';
const FIRST_GROUPING = '33333333-3333-7333-8333-333333333333';
const REPLACEMENT_GROUPING = '34343434-3434-7434-8434-343434343434';
const DROPPED_SOURCE = 'abababab-abab-7bab-abab-abababababab';

const THIRD = { migrationId: 'increment-3', cutoffAt: '2026-09-23T10:00:00Z' };

const versionColumns = [
  ...VERSION_COLUMNS,
  'upload_batch_id',
  'data_table_confirmed_at',
  'data_source_id',
  'goal_lower_comparison',
  'goal_lower_value',
  'goal_upper_comparison',
  'goal_upper_value',
  'goal_polarity',
  'numerator_definition',
];

function versions(
  name: string,
  dataSource: string | null,
  target: number | null,
  confirmedAt = '2026-01-01T00:00:00Z',
) {
  const goal = target === null ? [null, null] : ['less-than', target];
  const polarity = target === null ? null : 'higher-is-better';
  const row = [
    ...VERSION_ROW.slice(0, 4),
    name,
    ...VERSION_ROW.slice(5),
    SOURCE_ID,
    confirmedAt,
    dataSource,
    ...goal,
    null,
    null,
    polarity,
    `${name} numerator`,
  ];
  return { columns: versionColumns, rows: [row] };
}

function otherVersion() {
  const row = [OTHER_VERSION_ID, OTHER_INDICATOR_ID, ...VERSION_ROW.slice(2)];
  row[4] = 'Other indicator';
  row[5] = 'other-indicator';
  return [...row, ...versionColumns.slice(VERSION_COLUMNS.length).map(() => null)];
}

const indicators = {
  columns: ['short_id', 'id'],
  rows: [
    [108, INDICATOR_ID],
    [109, OTHER_INDICATOR_ID],
  ],
};

function observations(...rows: [id: string, year: number, value: number][]) {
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
    rows: rows.map(([id, year, value]) => [
      id,
      INDICATOR_ID,
      ENGLAND,
      SOURCE_ID,
      `${year}-01-01`,
      `${year}-12-31`,
      value,
      MALE,
      'pholio-migration',
    ]),
  };
}

function notes(...ids: string[]) {
  return {
    columns: ['observation_id', 'note_type_id'],
    rows: ids.map((id) => [id, NOTE_TYPE]),
  };
}

function dimensions(...ids: string[]) {
  return {
    columns: ['observation_id', 'dimension_type_id', 'dimension_value_id'],
    rows: ids.map((id) => [id, SEX, MALE]),
  };
}

function grouping(id: string) {
  return {
    columns: ['id', 'indicator_id', 'sex_id', 'age_id', 'year_range', 'period_kind'],
    rows: [[id, INDICATOR_ID, null, null, 1, 'annual']],
  };
}

/** The lists every package carries in full. */
async function references() {
  const [note] = await db.sql<
    { text: string; category: string }[]
  >`SELECT text, category FROM note_type ORDER BY id LIMIT 1`;
  if (!note) throw new Error('Missing core note type');
  return {
    note_type: {
      columns: ['id', 'text', 'category'],
      rows: [[NOTE_TYPE, note.text, note.category]],
    },
    dimension_type: {
      columns: ['id', 'name', 'dimension_class'],
      rows: [[SEX, 'Sex', 'core']],
    },
    dimension_value: {
      columns: ['id', 'dimension_type_id', 'name'],
      rows: [[MALE, SEX, 'Male']],
    },
  };
}

function covering(shortIds: number[]) {
  return {
    indicators: shortIds,
    indicatorTopics: shortIds.map((fingertipsId) => ({ topicId: db.topicId, fingertipsId })),
  };
}

function reclassified() {
  return {
    ...covering([108, 109]),
    indicatorClassifications: [{ fingertipsId: 108, classificationId: db.frameworkId }],
    indicatorDataUpdatedAt: { 108: '2026-09-20T00:00:00' },
  };
}

async function firstRelease() {
  const version = versions('First name', DROPPED_SOURCE, 5);
  await baseline({
    relationships: covering([108, 109]),
    upserts: {
      ...(await references()),
      indicator: indicators,
      data_source: { columns: ['id', 'name'], rows: [[DROPPED_SOURCE, 'Dropped source']] },
      indicator_version: { ...version, rows: [...version.rows, otherVersion()] },
      upload_batch: batch(SOURCE_ID),
      indicator_grouping: grouping(FIRST_GROUPING),
      observation: observations([FIRST, 2025, 10], [UNCHANGED, 2020, 1]),
      observation_dimension: dimensions(FIRST, UNCHANGED),
      observation_note: notes(FIRST, UNCHANGED),
    },
  });
}

async function secondRelease() {
  return apply({
    relationships: covering([108, 109]),
    upserts: {
      ...(await references()),
      indicator_version: versions('Second name', null, 6),
      indicator_grouping: grouping(REPLACEMENT_GROUPING),
      observation: observations([REPLACEMENT, 2025, 20], [SHORT_LIVED, 2024, 30]),
      observation_dimension: dimensions(REPLACEMENT, SHORT_LIVED),
      observation_note: notes(SHORT_LIVED),
    },
    deletes: {
      data_source: [DROPPED_SOURCE],
      indicator_grouping: [FIRST_GROUPING],
      observation: [FIRST],
      observation_dimension: [`${FIRST},${SEX}`],
      observation_note: [`${FIRST},${NOTE_TYPE}`],
    },
  });
}

async function thirdRelease() {
  return apply({
    ...THIRD,
    predecessor: 'increment-2',
    relationships: reclassified(),
    upserts: {
      ...(await references()),
      indicator_version: versions('Third name', null, null, '2026-03-01T00:00:00Z'),
      observation: observations([REPLACEMENT, 2025, 40]),
      observation_note: notes(REPLACEMENT),
    },
    deletes: {
      observation: [SHORT_LIVED],
      observation_dimension: [`${SHORT_LIVED},${SEX}`],
      observation_note: [`${SHORT_LIVED},${NOTE_TYPE}`],
    },
  });
}

/** The full snapshot of the third release, as the export that built its increment writes it. */
async function thirdSnapshot(options: MigrationFixtureOptions = {}, load = catchUp) {
  const version = versions('Third name', null, null, '2026-03-01T00:00:00Z');
  return load({
    ...THIRD,
    relationships: reclassified(),
    ...options,
    upserts: {
      ...(await references()),
      indicator: indicators,
      indicator_version: { ...version, rows: [...version.rows, otherVersion()] },
      upload_batch: batch(SOURCE_ID),
      indicator_grouping: grouping(REPLACEMENT_GROUPING),
      observation: observations([REPLACEMENT, 2025, 40], [UNCHANGED, 2020, 1]),
      observation_dimension: dimensions(REPLACEMENT, UNCHANGED),
      observation_note: notes(REPLACEMENT, UNCHANGED),
      ...options.upserts,
    },
  });
}

async function startDraft(indicatorId = INDICATOR_ID, slug = 'test-indicator') {
  const [draft] = await db.sql<{ id: string }[]>`
    INSERT INTO indicator_version (indicator_id, name, slug, created_by, updated_by)
    VALUES (${indicatorId}, 'Publisher draft', ${slug}, ${PUBLISHER}, ${PUBLISHER}) RETURNING id
  `;
  if (!draft) throw new Error('Missing publisher draft');
  return draft.id;
}

async function discard(draftId: string) {
  await db.sql`DELETE FROM indicator_version WHERE id = ${draftId}`;
}

const COMPARED = [
  'data_source',
  'indicator',
  'indicator_version',
  'indicator_version_batch',
  'indicator_version_topic',
  'indicator_version_subtopic',
  'indicator_version_classification',
  'indicator_version_source',
  'indicator_version_data_value',
  'indicator_version_goal',
  'upload_batch',
  'indicator_grouping',
  'observation',
  'observation_dimension',
  'observation_note',
];

/** Every row the migration writes, without the times the database stamps on them. */
async function contents() {
  const tables: Record<string, unknown[]> = {};
  for (const table of COMPARED) {
    const rows = await db.sql.unsafe<{ row: unknown }[]>(`
      SELECT to_jsonb(t) - 'created_at' - 'updated_at' - 'uploaded_at' AS row FROM "${table}" t
      ORDER BY (to_jsonb(t) - 'created_at' - 'updated_at' - 'uploaded_at')::text
    `);
    tables[table] = rows.map(({ row }) => row);
  }
  return tables;
}

async function nameOf(versionId: string) {
  const [row] = await db.sql<
    { name: string }[]
  >`SELECT name FROM indicator_version WHERE id = ${versionId}`;
  return row?.name;
}

/** Tags and untags the indicator as a topic's Indicators tab does, on every version it has. */
async function retag({ add, remove }: { add?: string; remove?: string }) {
  if (add) {
    await db.sql`
      INSERT INTO indicator_version_topic (indicator_version_id, topic_id)
      SELECT id, ${add} FROM indicator_version WHERE indicator_id = ${INDICATOR_ID}
    `;
    await recordRetag('indicator.tagged_from_topic');
  }
  if (remove) {
    await db.sql`
      DELETE FROM indicator_version_topic t USING indicator_version v
      WHERE v.id = t.indicator_version_id AND v.indicator_id = ${INDICATOR_ID}
        AND t.topic_id = ${remove}
    `;
    await recordRetag('indicator.untagged_from_topic');
  }
}

async function recordRetag(action: string) {
  await db.sql`
    INSERT INTO audit_log (actor_id, action, entity_type, entity_id, changes)
    VALUES (${PUBLISHER}, ${action}, 'indicator', ${INDICATOR_ID}, '{}')
  `;
}

async function subtopicElsewhere() {
  const [row] = await db.sql<{ id: string; topicId: string }[]>`
    SELECT id, topic_id AS "topicId" FROM subtopic WHERE topic_id <> ${db.topicId} ORDER BY id LIMIT 1
  `;
  if (!row) throw new Error('Missing core subtopic');
  return row;
}

async function placements() {
  return db.sql`
    SELECT t.topic_id AS topic, s.subtopic_id AS subtopic FROM indicator_version_topic t
    LEFT JOIN indicator_version_subtopic s USING (indicator_version_id, topic_id)
    WHERE t.indicator_version_id = ${VERSION_ID} ORDER BY 1, 2
  `;
}

/** The part of the public API's data version, and so of its ETags, that loading a package changes. */
async function publicVersion() {
  const [row] = await db.sql<{ version: string }[]>`
    SELECT applied_at::text AS version FROM published.data_migration_version
  `;
  return row?.version;
}

describe('catching up held indicators', () => {
  it('leaves an indicator as it would be had nobody drafted it', async () => {
    await firstRelease();
    await secondRelease();
    await thirdRelease();
    const unheld = await contents();
    expect(unheld.indicator_version_data_value).toHaveLength(1);
    expect(unheld.observation).toHaveLength(2);
    expect(unheld.observation_dimension).toHaveLength(2);
    expect(unheld.observation_note).toHaveLength(2);
    await db.empty();

    await firstRelease();
    const draft = await startDraft();
    await secondRelease();
    const third = await thirdRelease();
    expect(third.heldIndicators).toEqual([108]);
    expect(third.readyToCatchUp).toEqual([]);
    expect(await contents()).not.toEqual(unheld);
    await discard(draft);

    const result = await thirdSnapshot();

    expect(result).toMatchObject({
      applied: true,
      caughtUp: [108],
      heldIndicators: [],
      readyToCatchUp: [],
      changes: {
        observation: { upserts: 2, deletes: 2 },
        observation_dimension: { upserts: 2, deletes: 2 },
        observation_note: { upserts: 2, deletes: 2 },
      },
    });
    expect(await contents()).toEqual(unheld);
    expect(await db.sql`SELECT * FROM data_migration_held_row`).toEqual([]);
    expect(await db.sql`SELECT id FROM data_migration ORDER BY source_cutoff_at`).toEqual([
      { id: 'baseline-1' },
      { id: 'increment-2' },
      { id: 'increment-3' },
    ]);
  });

  it('takes the next release as usual once it has caught up', async () => {
    await firstRelease();
    const draft = await startDraft();
    await secondRelease();
    await discard(draft);
    expect((await thirdRelease()).readyToCatchUp).toEqual([108]);
    await thirdSnapshot();

    const next = await apply({
      migrationId: 'increment-4',
      predecessor: 'increment-3',
      cutoffAt: '2026-09-24T10:00:00Z',
      relationships: reclassified(),
      upserts: {
        ...(await references()),
        indicator_version: versions('Fourth name', null, null),
      },
      deletes: {
        observation: [REPLACEMENT],
        observation_dimension: [`${REPLACEMENT},${SEX}`],
        observation_note: [`${REPLACEMENT},${NOTE_TYPE}`],
      },
    });

    expect(next.heldIndicators).toEqual([]);
    expect(await nameOf(VERSION_ID)).toBe('Fourth name');
    expect(await db.sql`SELECT id FROM observation`).toEqual([{ id: UNCHANGED }]);
  });

  it.each(['draft', 'published'])(
    'never touches an indicator with a %s of a publisher',
    async (status) => {
      await firstRelease();
      const version = await startDraft();
      if (status === 'published') {
        await db.sql`UPDATE indicator_version SET status = 'published', published_at = '2026-10-01', is_locked = true WHERE id = ${version}`;
      }
      await secondRelease();
      await thirdRelease();
      const before = await contents();

      const result = await thirdSnapshot();

      expect(result).toMatchObject({
        applied: false,
        caughtUp: [],
        heldIndicators: [108],
        readyToCatchUp: [],
      });
      expect(await contents()).toEqual(before);
    },
  );

  it('catches up one indicator while another is still being worked on', async () => {
    const otherRenamed = () => {
      const version = versions('Second name', null, 6);
      const other = otherVersion();
      other[4] = 'Other renamed';
      return { ...version, rows: [...version.rows, other] };
    };
    await firstRelease();
    const draft = await startDraft();
    await startDraft(OTHER_INDICATOR_ID, 'other-indicator');
    await apply({
      relationships: covering([108, 109]),
      upserts: { indicator_version: otherRenamed() },
    });
    await discard(draft);

    const result = await catchUp({
      migrationId: 'increment-2',
      cutoffAt: '2026-09-22T10:00:00Z',
      relationships: covering([108, 109]),
      upserts: {
        indicator: indicators,
        indicator_version: otherRenamed(),
        upload_batch: batch(SOURCE_ID),
      },
    });

    expect(result).toMatchObject({ caughtUp: [108], heldIndicators: [109] });
    expect(await nameOf(VERSION_ID)).toBe('Second name');
    expect(await nameOf(OTHER_VERSION_ID)).toBe('Other indicator');
  });

  it('removes an indicator Fingertips withdrew while it was held', async () => {
    await firstRelease();
    const draft = await startDraft();
    const withdrawn = {
      relationships: covering([109]),
    };
    await apply({
      ...withdrawn,
      deletes: {
        indicator: [INDICATOR_ID],
        indicator_version: [VERSION_ID],
        upload_batch: [SOURCE_ID],
      },
    });
    await discard(draft);

    const result = await catchUp({
      ...withdrawn,
      migrationId: 'increment-2',
      cutoffAt: '2026-09-22T10:00:00Z',
      upserts: {
        indicator: { ...indicators, rows: [[109, OTHER_INDICATOR_ID]] },
        indicator_version: { columns: versionColumns, rows: [otherVersion()] },
      },
    });

    expect(result).toMatchObject({ caughtUp: [108], heldIndicators: [] });
    expect(await db.sql`SELECT short_id FROM indicator`).toEqual([{ short_id: 109 }]);
    expect(await db.sql`SELECT id FROM observation`).toEqual([]);
    expect(await db.sql`SELECT id FROM upload_batch`).toEqual([]);
  });

  it('keeps a dropped data source that a publisher has since used elsewhere', async () => {
    await firstRelease();
    const draft = await startDraft();
    await secondRelease();
    await thirdRelease();
    await discard(draft);
    const other = await startDraft(OTHER_INDICATOR_ID, 'other-indicator');
    await db.sql`UPDATE indicator_version SET data_source_id = ${DROPPED_SOURCE} WHERE id = ${other}`;

    expect((await thirdSnapshot()).caughtUp).toEqual([108]);

    expect(await db.sql`SELECT id FROM data_source`).toEqual([{ id: DROPPED_SOURCE }]);
  });

  it('never touches an indicator a publisher uploaded data to, whoever wrote its version', async () => {
    await firstRelease();
    const draft = await startDraft();
    await secondRelease();
    await thirdRelease();
    await discard(draft);
    const uploaded = '12121212-1212-7212-8212-121212121212';
    await db.sql`
      INSERT INTO upload_batch (id, indicator_id, indicator_version_id, original_filename, uploaded_by)
      VALUES (${uploaded}, ${INDICATOR_ID}, ${VERSION_ID}, 'publisher.csv', ${PUBLISHER})
    `;
    const before = await contents();

    expect(await thirdSnapshot()).toMatchObject({
      applied: false,
      heldIndicators: [108],
      readyToCatchUp: [],
    });
    expect(await contents()).toEqual(before);
  });

  it('refuses a snapshot that gives it a row of an indicator it is not catching up', async () => {
    await firstRelease();
    const draft = await startDraft();
    await secondRelease();
    await thirdRelease();
    await discard(draft);
    const foreign = '13131313-1313-7313-8313-131313131313';
    await db.sql`
      INSERT INTO indicator_grouping (id, indicator_id, year_range, period_kind)
      VALUES (${foreign}, ${OTHER_INDICATOR_ID}, 1, 'annual')
    `;

    await expect(
      thirdSnapshot({ upserts: { indicator_grouping: grouping(foreign) } }),
    ).rejects.toThrow('would take 1 indicator_grouping rows from another indicator');
  });

  it.each([
    ['area', 'area staged 1 reference rows; package declares 2'],
    ['data_source', 'data_source staged 0 rows; package declares 2'],
  ])('refuses a snapshot whose %s file is short of its manifest', async (table, error) => {
    await firstRelease();
    const draft = await startDraft();
    await secondRelease();
    await thirdRelease();
    await discard(draft);
    const before = await contents();

    await expect(thirdSnapshot({ declaredRows: { [table]: 2 } })).rejects.toThrow(error);

    expect(await contents()).toEqual(before);
  });

  it('takes a row that moves to a held indicator once that has caught up', async () => {
    const MOVED = '13131313-1313-7313-8313-131313131313';
    await firstRelease();
    await db.sql`
      INSERT INTO indicator_grouping (id, indicator_id, year_range, period_kind)
      VALUES (${MOVED}, ${OTHER_INDICATOR_ID}, 3, 'annual')
    `;
    const draft = await startDraft();
    await secondRelease();
    const move = async () =>
      apply({
        ...THIRD,
        predecessor: 'increment-2',
        relationships: covering([108, 109]),
        upserts: {
          ...(await references()),
          indicator_grouping: {
            ...grouping(MOVED),
            rows: [[MOVED, INDICATOR_ID, null, null, 3, 'annual']],
          },
        },
      });
    await expect(move()).rejects.toThrow('would move 1 indicator_grouping rows');

    await discard(draft);
    const second = versions('Second name', null, 6);
    const snapshot = await thirdSnapshot({
      migrationId: 'increment-2',
      cutoffAt: '2026-09-22T10:00:00Z',
      relationships: covering([108, 109]),
      upserts: { indicator_version: { ...second, rows: [...second.rows, otherVersion()] } },
    });
    expect(snapshot.caughtUp).toEqual([108]);

    expect(await move()).toMatchObject({ applied: true, heldIndicators: [] });
    expect(await db.sql`SELECT indicator_id FROM indicator_grouping WHERE id = ${MOVED}`).toEqual([
      { indicator_id: INDICATOR_ID },
    ]);
  });

  it('keeps track of a withheld row that moves between two held indicators', async () => {
    await firstRelease();
    const draft = await startDraft();
    await startDraft(OTHER_INDICATOR_ID, 'other-indicator');
    await secondRelease();
    const moved = observations([SHORT_LIVED, 2024, 30]);
    moved.rows = moved.rows.map((row) =>
      row.map((cell, index) => (index === 1 ? OTHER_INDICATOR_ID : cell)),
    );
    await apply({
      ...THIRD,
      predecessor: 'increment-2',
      relationships: reclassified(),
      upserts: { ...(await references()), observation: moved },
    });
    await discard(draft);
    expect((await thirdSnapshot()).caughtUp).toEqual([108]);

    const next = await apply({
      migrationId: 'increment-4',
      predecessor: 'increment-3',
      cutoffAt: '2026-09-24T10:00:00Z',
      relationships: reclassified(),
      upserts: await references(),
      deletes: {
        observation: [SHORT_LIVED],
        observation_dimension: [`${SHORT_LIVED},${SEX}`],
        observation_note: [`${SHORT_LIVED},${NOTE_TYPE}`],
      },
    });

    expect(next.applied).toBe(true);
    expect(next.heldIndicators).toEqual([109]);
  });

  it.each([
    ['tags', () => ({ ...reclassified(), indicatorDataUpdatedAt: {} })],
    [
      'topics',
      () => ({
        ...covering([108, 109]),
        indicatorTopics: [{ topicId: db.topicId, fingertipsId: 109 }],
        areaContextIndicators: [108],
      }),
    ],
    [
      'update date',
      () => ({
        ...covering([108, 109]),
        indicatorDataUpdatedAt: { 108: '2026-09-20T00:00:00' },
      }),
    ],
  ])('holds and catches up an indicator whose %s alone changed', async (_, relationships) => {
    const release = { migrationId: 'increment-2', cutoffAt: '2026-09-22T10:00:00Z' };
    const snapshot = async () =>
      thirdSnapshot({
        ...release,
        relationships: relationships(),
        upserts: {
          data_source: { columns: ['id', 'name'], rows: [[DROPPED_SOURCE, 'Dropped source']] },
          indicator_version: {
            columns: versionColumns,
            rows: [...versions('First name', DROPPED_SOURCE, 5).rows, otherVersion()],
          },
          indicator_grouping: grouping(FIRST_GROUPING),
          observation: observations([FIRST, 2025, 10], [UNCHANGED, 2020, 1]),
          observation_dimension: dimensions(FIRST, UNCHANGED),
          observation_note: notes(FIRST, UNCHANGED),
        },
      });
    await firstRelease();
    await apply({ relationships: relationships(), upserts: await references() });
    const unheld = await contents();
    await db.empty();

    await firstRelease();
    const draft = await startDraft();
    const result = await apply({ relationships: relationships(), upserts: await references() });
    expect(result.heldIndicators).toEqual([108]);
    await discard(draft);
    expect(await contents()).not.toEqual(unheld);

    expect((await snapshot()).caughtUp).toEqual([108]);
    expect(await contents()).toEqual(unheld);
  });

  it('does not hold an indicator with a draft whose topics and tags stay the same', async () => {
    await firstRelease();
    await startDraft();

    const result = await apply({
      relationships: covering([108, 109]),
      upserts: await references(),
    });

    expect(result.heldIndicators).toEqual([]);
  });

  it('changes nothing when it is run again', async () => {
    await firstRelease();
    const draft = await startDraft();
    await secondRelease();
    await thirdRelease();
    await discard(draft);
    await thirdSnapshot();
    const before = await contents();

    expect(await thirdSnapshot()).toMatchObject({ applied: false, caughtUp: [] });
    expect(await contents()).toEqual(before);
  });

  it('changes the public API data version only when an indicator catches up', async () => {
    await firstRelease();
    const draft = await startDraft();
    await secondRelease();
    await thirdRelease();
    const held = await publicVersion();

    await thirdSnapshot();
    expect(await publicVersion()).toBe(held);

    await discard(draft);
    await thirdSnapshot();
    const caughtUp = await publicVersion();
    expect(caughtUp).not.toBe(held);

    await thirdSnapshot();
    expect(await publicVersion()).toBe(caughtUp);
  });

  it('refuses the snapshot of a release that is not the last one loaded', async () => {
    await firstRelease();
    const draft = await startDraft();
    await secondRelease();
    await thirdRelease();
    await discard(draft);

    await expect(
      thirdSnapshot({ migrationId: 'increment-2', cutoffAt: '2026-09-22T10:00:00Z' }),
    ).rejects.toThrow('increment-2 is not the latest migration');
    expect(await nameOf(VERSION_ID)).toBe('First name');
  });

  it('refuses any snapshot but the one its increment was built from', async () => {
    const notTheSnapshot = 'not the snapshot that increment-3 was built from';
    await firstRelease();
    const draft = await startDraft();
    const otherDraft = await startDraft(OTHER_INDICATOR_ID, 'other-indicator');
    await secondRelease();
    await thirdRelease();
    await discard(draft);
    await expect(thirdSnapshot({}, baseline)).rejects.toThrow(notTheSnapshot);
    expect(await nameOf(VERSION_ID)).toBe('First name');

    expect((await thirdSnapshot()).caughtUp).toEqual([108]);
    await discard(otherDraft);
    const before = await contents();

    await expect(thirdSnapshot({ relationships: covering([108, 109]) }, baseline)).rejects.toThrow(
      notTheSnapshot,
    );
    expect(await contents()).toEqual(before);
    expect(await thirdSnapshot({}, baseline)).toMatchObject({ applied: false });
  });

  it('drops a note Fingertips took off an observation it kept', async () => {
    const release = { relationships: covering([108, 109]) };
    await firstRelease();
    const draft = await startDraft();
    const held = await apply({
      ...release,
      upserts: await references(),
      deletes: { observation_note: [`${UNCHANGED},${NOTE_TYPE}`] },
    });
    expect(held.heldIndicators).toEqual([108]);
    await discard(draft);
    const version = versions('First name', DROPPED_SOURCE, 5);

    await thirdSnapshot({
      ...release,
      migrationId: 'increment-2',
      cutoffAt: '2026-09-22T10:00:00Z',
      upserts: {
        data_source: { columns: ['id', 'name'], rows: [[DROPPED_SOURCE, 'Dropped source']] },
        indicator_version: { ...version, rows: [...version.rows, otherVersion()] },
        indicator_grouping: grouping(FIRST_GROUPING),
        observation: observations([FIRST, 2025, 10], [UNCHANGED, 2020, 1]),
        observation_dimension: dimensions(FIRST, UNCHANGED),
        observation_note: notes(FIRST),
      },
    });

    expect(await db.sql`SELECT observation_id FROM observation_note`).toEqual([
      { observation_id: FIRST },
    ]);
  });

  it('keeps holding an observation Fingertips deletes and later brings back', async () => {
    await firstRelease();
    await startDraft();
    await secondRelease();

    const result = await apply({
      ...THIRD,
      predecessor: 'increment-2',
      relationships: covering([108, 109]),
      upserts: {
        ...(await references()),
        observation: observations([FIRST, 2025, 99]),
        observation_dimension: dimensions(FIRST),
        observation_note: notes(FIRST),
      },
    });

    expect(result).toMatchObject({ applied: true, heldIndicators: [108] });
    expect(await db.sql`SELECT value FROM observation WHERE id = ${FIRST}`).toEqual([
      { value: 10 },
    ]);
  });
});

describe('topics an admin changed from a topic page', () => {
  it('keeps a tag and its subtopic, and still takes the data', async () => {
    const { id: subtopicId, topicId } = await subtopicElsewhere();
    await firstRelease();
    await retag({ add: topicId });
    await db.sql`
      INSERT INTO indicator_version_subtopic (indicator_version_id, topic_id, subtopic_id)
      VALUES (${VERSION_ID}, ${topicId}, ${subtopicId})
    `;
    const tagged = await placements();
    expect(tagged).toHaveLength(2);

    const result = await secondRelease();

    expect(result.heldIndicators).toEqual([]);
    expect(await nameOf(VERSION_ID)).toBe('Second name');
    expect(await placements()).toEqual(tagged);
  });

  it('does not put back a topic an admin removed', async () => {
    const { topicId } = await subtopicElsewhere();
    await firstRelease();
    await retag({ add: topicId, remove: db.topicId });

    await secondRelease();

    expect(await placements()).toEqual([{ topic: topicId, subtopic: null }]);
  });

  it('does not hold a drafted indicator for a change the admin made', async () => {
    const { topicId } = await subtopicElsewhere();
    await firstRelease();
    await startDraft();
    await retag({ add: topicId });

    const result = await apply({
      relationships: covering([108, 109]),
      upserts: await references(),
    });

    expect(result.heldIndicators).toEqual([]);
  });

  it('keeps them when the indicator catches up', async () => {
    const { topicId } = await subtopicElsewhere();
    await firstRelease();
    const draft = await startDraft();
    await secondRelease();
    await thirdRelease();
    await retag({ add: topicId, remove: db.topicId });
    await db.sql`DELETE FROM indicator_version_topic WHERE indicator_version_id = ${draft}`;
    await discard(draft);

    expect((await thirdSnapshot()).caughtUp).toEqual([108]);

    expect(await nameOf(VERSION_ID)).toBe('Third name');
    expect(await placements()).toEqual([{ topic: topicId, subtopic: null }]);
  });
});

describe('highlights an admin chose on a topic page', () => {
  const DIABETES_ID = '019f93b8-2b47-75d0-b03a-edb8e3fdd4b8';
  const highlights = () => db.sql`SELECT topic_id, indicator_id FROM topic_highlight`;

  it('keeps them through an increment and a catch-up', async () => {
    await firstRelease();
    await db.sql`
      INSERT INTO topic_highlight (topic_id, indicator_id) VALUES (${db.topicId}, ${INDICATOR_ID})
    `;
    const chosen = await highlights();
    const draft = await startDraft();
    await secondRelease();
    await thirdRelease();
    expect(await highlights()).toEqual(chosen);
    await discard(draft);

    expect((await thirdSnapshot()).caughtUp).toEqual([108]);

    expect(await highlights()).toEqual(chosen);
  });

  it('does not highlight again what an admin stopped highlighting', async () => {
    await firstRelease();
    const draft = await startDraft();
    await secondRelease();
    await thirdRelease();
    await discard(draft);
    // 241 is one of the indicators a baseline highlights on Diabetes.
    const [listed] = await db.sql<{ id: string }[]>`
      WITH added AS (
        INSERT INTO indicator (short_id, team_id)
        SELECT 241, team_id FROM indicator WHERE id = ${INDICATOR_ID} RETURNING id
      ), published AS (
        INSERT INTO indicator_version
          (indicator_id, name, slug, status, published_at, created_by, updated_by)
        SELECT id, 'Listed', 'listed', 'published', now(), ${PUBLISHER}, ${PUBLISHER} FROM added
        RETURNING id
      )
      INSERT INTO indicator_version_topic (indicator_version_id, topic_id)
      SELECT id, ${DIABETES_ID} FROM published RETURNING indicator_version_id AS id
    `;
    expect(listed).toBeDefined();

    expect((await thirdSnapshot()).caughtUp).toEqual([108]);

    expect(await highlights()).toEqual([]);
  });
});
