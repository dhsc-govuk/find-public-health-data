import { z } from '@fphd/config';
import { SLUG_PATTERN } from '@fphd/utils/slug';
import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

import { timestamps, uuidPrimaryKey } from './helpers.ts';
import { indicator, indicatorVersion } from './indicator.ts';
import { audit } from './user.ts';

/**
 * A topic is a draft until it is published, and live from then until it is retired. Only a live
 * topic appears in the published views. A topic can only be retired once it has been published.
 */
export const topic = pgTable(
  'topic',
  {
    id: uuidPrimaryKey(),
    slug: text().notNull().unique(),
    title: text().notNull(),
    description: text().notNull(),
    publishedAt: timestamp({ withTimezone: true }),
    retiredAt: timestamp({ withTimezone: true }),
    ...audit,
  },
  (t) => [
    check(
      'topic_retired_after_published',
      sql`${t.retiredAt} IS NULL OR ${t.publishedAt} IS NOT NULL`,
    ),
  ],
);

/**
 * Every slug a topic has carried, its current one included, so a link made before a rename
 * still finds the topic. The slug is the key, so a slug belongs to one topic for good: no other
 * topic can take it, even after the first topic moves on. Deleting the topic deletes its slugs.
 */
export const topicSlug = pgTable(
  'topic_slug',
  {
    slug: text().primaryKey(),
    topicId: uuid()
      .notNull()
      .references(() => topic.id, { onDelete: 'cascade' }),
  },
  (t) => [index('idx_topic_slug_topic').on(t.topicId)],
);

/**
 * Which topics an indicator version belongs to. Many-to-many in both directions: an
 * indicator is reachable from several topics, and a topic lists many indicators.
 */
export const indicatorVersionTopic = pgTable(
  'indicator_version_topic',
  {
    indicatorVersionId: uuid().notNull(),
    topicId: uuid().notNull(),
  },
  (t) => [
    primaryKey({ name: 'indicator_version_topic_pk', columns: [t.indicatorVersionId, t.topicId] }),
    foreignKey({
      name: 'indicator_version_topic_version_fk',
      columns: [t.indicatorVersionId],
      foreignColumns: [indicatorVersion.id],
    }),
    foreignKey({
      name: 'indicator_version_topic_topic_fk',
      columns: [t.topicId],
      foreignColumns: [topic.id],
    }),
    index('idx_indicator_version_topic_topic').on(t.topicId),
  ],
);

/**
 * The indicators a topic highlights on its public page. A highlight belongs to the topic, not to
 * an indicator version: the published view shows it only while the indicator's published version
 * has the topic, so an update published without the topic hides it.
 */
export const topicHighlight = pgTable(
  'topic_highlight',
  {
    topicId: uuid()
      .notNull()
      .references(() => topic.id, { onDelete: 'cascade' }),
    indicatorId: uuid()
      .notNull()
      .references(() => indicator.id, { onDelete: 'cascade' }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'topic_highlight_pk', columns: [t.topicId, t.indicatorId] }),
    index('idx_topic_highlight_indicator').on(t.indicatorId),
  ],
);

/**
 * The markdown a topic's public page shows on its More information tab, one field to a column.
 * Each is null until an admin adds it, and again once they clear it. The page's overview summary
 * is the topic's own `description`. Clearing every field keeps the row, so the core data import,
 * which only inserts, does not bring the content back.
 */
export const topicContent = pgTable('topic_content', {
  topicId: uuid()
    .primaryKey()
    .references(() => topic.id, { onDelete: 'cascade' }),
  officialStatistics: text(),
  reports: text(),
  regionalAndLocal: text(),
  otherInformation: text(),
});

/**
 * A topic as supplied by a caller (the import file today, publisher CRUD later).
 * Timestamps are deliberately absent — the database manages them.
 */
export const topicRecordSchema = z.object({
  id: z.uuidv7(),
  slug: z.string().min(1).regex(SLUG_PATTERN, 'slug must be lowercase, hyphen-separated words'),
  title: z.string().min(1),
  description: z.string().min(1),
});

export type TopicRecord = z.infer<typeof topicRecordSchema>;

export const subtopic = pgTable(
  'subtopic',
  {
    id: uuidPrimaryKey(),
    topicId: uuid()
      .notNull()
      .references(() => topic.id, { onDelete: 'cascade' }),
    slug: text().notNull(),
    title: text().notNull(),
    ...timestamps,
  },
  (t) => [
    unique('subtopic_topic_slug_unique').on(t.topicId, t.slug),
    unique('subtopic_id_topic_unique').on(t.id, t.topicId),
  ],
);

export const indicatorVersionSubtopic = pgTable(
  'indicator_version_subtopic',
  {
    indicatorVersionId: uuid().notNull(),
    topicId: uuid().notNull(),
    subtopicId: uuid().notNull(),
  },
  (t) => [
    primaryKey({
      name: 'indicator_version_subtopic_pk',
      columns: [t.indicatorVersionId, t.subtopicId],
    }),
    foreignKey({
      name: 'indicator_version_subtopic_topic_fk',
      columns: [t.indicatorVersionId, t.topicId],
      foreignColumns: [indicatorVersionTopic.indicatorVersionId, indicatorVersionTopic.topicId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'indicator_version_subtopic_subtopic_fk',
      columns: [t.subtopicId, t.topicId],
      foreignColumns: [subtopic.id, subtopic.topicId],
    }),
    index('idx_indicator_version_subtopic_subtopic').on(t.subtopicId),
  ],
);

export const subtopicRecordSchema = z.object({
  id: z.uuidv7(),
  topicId: z.uuidv7(),
  slug: z.string().min(1).regex(SLUG_PATTERN),
  title: z.string().min(1),
});

export type SubtopicRecord = z.infer<typeof subtopicRecordSchema>;

/**
 * A topic's page content as the core data file supplies it. A field left out has no content.
 * The overview summary is the topic record's description.
 */
/** The most characters a page content field holds, as the edit page allows. */
const TOPIC_CONTENT_MAX_LENGTH = 10_000;

const topicContentText = z.string().min(1).max(TOPIC_CONTENT_MAX_LENGTH).optional();

export const topicContentRecordSchema = z.object({
  topicId: z.uuidv7(),
  officialStatistics: topicContentText,
  reports: topicContentText,
  regionalAndLocal: topicContentText,
  otherInformation: topicContentText,
});

export type TopicContentRecord = z.infer<typeof topicContentRecordSchema>;
