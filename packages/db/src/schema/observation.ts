import type { ObservationPeriodType } from '@fphd/utils/observation-series';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  doublePrecision,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { dimensionValue } from './dimension.ts';
import { area } from './geography.ts';
import { literals, uuidPrimaryKey } from './helpers.ts';
import { indicator } from './indicator.ts';
import { uploadBatch } from './upload.ts';

/** What an observation's note is about. */
export const NOTE_TYPE_CATEGORIES = [
  'disclosure',
  'quality',
  'geographic',
  'methodological',
  'estimation',
  'missing',
  'contextual',
] as const;

export const noteType = pgTable(
  'note_type',
  {
    id: uuidPrimaryKey(),
    text: text().notNull().unique(),
    category: text({ enum: NOTE_TYPE_CATEGORIES }).notNull(),
  },
  (t) => [
    check('note_type_category_check', sql`${t.category} IN (${literals(NOTE_TYPE_CATEGORIES)})`),
  ],
);

/**
 * A note type's code in the public API, such as `n101`: short, because rows carry it, and the
 * Fingertips ValueNoteID users know. Reference data the core data import loads.
 */
export const noteTypePublic = pgTable('note_type_public', {
  id: uuid()
    .primaryKey()
    .references(() => noteType.id, { onUpdate: 'cascade', onDelete: 'cascade' }),
  code: text().notNull().unique(),
});

// Explicit column names where Drizzle's snake_case transform would drop the
// underscore before digits (denominator2 -> denominator2, lowerCi95 -> lower_ci95).
export const observation = pgTable(
  'observation',
  {
    id: uuidPrimaryKey(),
    indicatorId: uuid()
      .notNull()
      .references(() => indicator.id),
    areaId: uuid()
      .notNull()
      .references(() => area.id),
    fromDate: date().notNull(),
    toDate: date().notNull(),
    periodType: text().$type<ObservationPeriodType>(),
    // A retained cycle needs its own identity even when Fingertips selects another baseline.
    isCurrentSeries: boolean().notNull().default(true),
    value: doublePrecision(),
    count: doublePrecision(),
    numerator: doublePrecision(),
    denominator: doublePrecision(),
    denominator2: doublePrecision('denominator_2'),
    lowerCi95: doublePrecision('lower_ci_95'),
    upperCi95: doublePrecision('upper_ci_95'),
    lowerCi998: doublePrecision('lower_ci_998'),
    upperCi998: doublePrecision('upper_ci_998'),
    uploadBatchId: uuid().notNull(),
    // Written by whoever inserts the row, from the dimension values it is about to bridge to.
    dimensionKey: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // Pairing upload_batch_id with indicator_id guarantees an observation's batch
    // belongs to the same indicator the observation records.
    foreignKey({
      columns: [t.uploadBatchId, t.indicatorId],
      foreignColumns: [uploadBatch.id, uploadBatch.indicatorId],
      name: 'observation_upload_batch_indicator_fk',
    }),
    check(
      'observation_period_type_check',
      sql`${t.periodType} IS NULL OR ${t.periodType} = 'cumulative-quarter-' || to_char(${t.fromDate}, 'YYYY-MM-DD')`,
    ),
    check('observation_date_order_check', sql`${t.fromDate} <= ${t.toDate}`),
    // The natural key: one row per area, period and dimension values within a batch. Leading with
    // the batch, it also serves lookups by batch.
    uniqueIndex('idx_observation_batch_area_dates_dimension_key').on(
      t.uploadBatchId,
      t.areaId,
      t.fromDate,
      t.toDate,
      t.dimensionKey,
      sql`coalesce(${t.periodType}, '')`,
    ),
    // The segment is last so that one population's figures are found without reading every breakdown.
    index('idx_observation_indicator_dates_dimension').on(
      t.indicatorId,
      t.fromDate,
      t.toDate,
      t.dimensionKey,
    ),
    index('idx_observation_indicator_area_from').on(t.indicatorId, t.areaId, t.fromDate),
    // Only cumulative quarter observations, which few indicators have. Finding an indicator's
    // cumulative series then reads these rows alone, not all of its observations.
    index('idx_observation_cumulative_indicator_dimension_key')
      .on(t.indicatorId, t.dimensionKey)
      .where(sql`${t.periodType} LIKE 'cumulative-quarter-%'`),
  ],
);

/** Why an update replaced a published row: the figure was updated, or it was wrong. */
export const OBSERVATION_CHANGE_TYPES = ['revised', 'corrected'] as const;

export type ObservationChangeType = (typeof OBSERVATION_CHANGE_TYPES)[number];

/**
 * The rows an upload replaced with rows of its own. A replaced row stays part of any version whose
 * list of batches does not include the batch in `superseded_by`, such as the published version while
 * the update is a draft.
 */
export const observationSuperseded = pgTable(
  'observation_superseded',
  {
    observationId: uuid().notNull(),
    supersededBy: uuid().notNull(),
    changeType: text({ enum: OBSERVATION_CHANGE_TYPES }).notNull(),
  },
  (t) => [
    // The observation comes first, because reads look up each observation's records by this key.
    primaryKey({ columns: [t.observationId, t.supersededBy] }),
    foreignKey({
      name: 'observation_superseded_observation_fk',
      columns: [t.observationId],
      foreignColumns: [observation.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'observation_superseded_superseded_by_fk',
      columns: [t.supersededBy],
      foreignColumns: [uploadBatch.id],
    }).onDelete('cascade'),
    check(
      'observation_superseded_change_type_check',
      sql`${t.changeType} IN (${literals(OBSERVATION_CHANGE_TYPES)})`,
    ),
  ],
);

// dimension_type_id is denormalised onto the bridge so its primary key can hold
// an observation to one value per dimension type; the composite foreign key
// keeps it consistent with the referenced dimension value.
export const observationDimension = pgTable(
  'observation_dimension',
  {
    observationId: uuid()
      .notNull()
      .references(() => observation.id, { onDelete: 'cascade' }),
    dimensionValueId: uuid().notNull(),
    dimensionTypeId: uuid().notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.dimensionValueId, t.dimensionTypeId],
      foreignColumns: [dimensionValue.id, dimensionValue.dimensionTypeId],
      name: 'observation_dimension_value_type_fk',
    }),
    primaryKey({
      name: 'observation_dimension_pk',
      columns: [t.observationId, t.dimensionTypeId],
    }),
    // Finds the observations that carry a dimension value. Queries that ask whether a value is in
    // use need it, and so does the foreign key when a dimension value changes or is deleted.
    index('idx_observation_dimension_value').on(t.dimensionValueId),
  ],
);

export const observationNote = pgTable(
  'observation_note',
  {
    observationId: uuid()
      .notNull()
      .references(() => observation.id, { onDelete: 'cascade' }),
    noteTypeId: uuid()
      .notNull()
      .references(() => noteType.id),
  },
  (t) => [primaryKey({ name: 'observation_note_pk', columns: [t.observationId, t.noteTypeId] })],
);

export const indicatorGrouping = pgTable(
  'indicator_grouping',
  {
    id: uuidPrimaryKey(),
    indicatorId: uuid()
      .notNull()
      .references(() => indicator.id, { onDelete: 'cascade' }),
    sexId: uuid().references(() => dimensionValue.id),
    ageId: uuid().references(() => dimensionValue.id),
    yearRange: integer().notNull(),
    periodKind: text({ enum: ['annual', 'quarterly', 'monthly'] }).notNull(),
  },
  (t) => [
    index('idx_indicator_grouping_indicator').on(t.indicatorId),
    unique('indicator_grouping_tuple')
      .on(t.indicatorId, t.sexId, t.ageId, t.yearRange, t.periodKind)
      .nullsNotDistinct(),
    check(
      'indicator_grouping_period_kind_check',
      sql`${t.periodKind} IN ('annual', 'quarterly', 'monthly')`,
    ),
  ],
);
