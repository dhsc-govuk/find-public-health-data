import { ENGLAND_AREA_CODE } from '@fphd/utils/observation-series';
import { asc, eq, inArray, or } from 'drizzle-orm';

import type { DatabaseReader } from './client.ts';
import { indicatorTrendDirections } from './indicator-trends.ts';
import type { ViewSet } from './schema/index.ts';

/** A topic as the public read surface serves it: no writers. */
export type Topic = ViewSet['topic']['$inferSelect'];

/** All topics, ordered alphabetically by title. */
export async function listTopics(db: DatabaseReader, views: ViewSet): Promise<Topic[]> {
  const { topic: publishedTopic } = views;
  return db.select().from(publishedTopic).orderBy(asc(publishedTopic.title));
}

/**
 * The topic that carries the slug now or carried it before a rename, so a link made before the
 * rename still finds the topic. `undefined` if no topic has carried it. A slug belongs to one
 * topic for good, so at most one topic matches. The caller lower-cases the slug first, and tells
 * an earlier slug from the current one by comparing it with the topic's own.
 */
export async function getTopicBySlug(
  db: DatabaseReader,
  views: ViewSet,
  slug: string,
): Promise<Topic | undefined> {
  const { topic: publishedTopic, topicSlug: publishedTopicSlug } = views;
  const rows = await db
    .select()
    .from(publishedTopic)
    .where(
      or(
        eq(publishedTopic.slug, slug),
        inArray(
          publishedTopic.id,
          db
            .select({ topicId: publishedTopicSlug.topicId })
            .from(publishedTopicSlug)
            .where(eq(publishedTopicSlug.slug, slug)),
        ),
      ),
    );
  return rows[0];
}

export async function listTopicSubtopics(db: DatabaseReader, views: ViewSet, slug: string) {
  const { subtopic: publishedSubtopic, topic: publishedTopic } = views;
  return db
    .select({ slug: publishedSubtopic.slug, title: publishedSubtopic.title })
    .from(publishedSubtopic)
    .innerJoin(publishedTopic, eq(publishedSubtopic.topicId, publishedTopic.id))
    .where(eq(publishedTopic.slug, slug))
    .orderBy(asc(publishedSubtopic.title));
}

/**
 * The short ids of the indicators the topic highlights, by indicator name. Only an indicator
 * whose published version has the topic is highlighted.
 */
export async function listTopicHighlights(
  db: DatabaseReader,
  views: ViewSet,
  slug: string,
): Promise<number[]> {
  const { indicator, topic, topicHighlight } = views;
  const rows = await db
    .select({ shortId: indicator.shortId })
    .from(topicHighlight)
    .innerJoin(topic, eq(topicHighlight.topicId, topic.id))
    .innerJoin(indicator, eq(topicHighlight.indicatorId, indicator.id))
    .where(eq(topic.slug, slug))
    .orderBy(asc(indicator.name), asc(indicator.shortId));
  return rows.map(({ shortId }) => shortId);
}

/** The markdown a topic's More information tab shows, each field null without content. */
export interface TopicContent {
  officialStatistics: string | null;
  reports: string | null;
  regionalAndLocal: string | null;
  otherInformation: string | null;
}

const NO_CONTENT: TopicContent = {
  officialStatistics: null,
  reports: null,
  regionalAndLocal: null,
  otherInformation: null,
};

/** The topic's page content. A live topic with none yet has every field null. */
export async function getTopicContent(
  db: DatabaseReader,
  views: ViewSet,
  slug: string,
): Promise<TopicContent> {
  const { topic, topicContent } = views;
  const [row] = await db
    .select({
      officialStatistics: topicContent.officialStatistics,
      reports: topicContent.reports,
      regionalAndLocal: topicContent.regionalAndLocal,
      otherInformation: topicContent.otherInformation,
    })
    .from(topicContent)
    .innerJoin(topic, eq(topicContent.topicId, topic.id))
    .where(eq(topic.slug, slug));
  return row ?? NO_CONTENT;
}

export interface TopicTrendSummary {
  total: number;
  better: number;
  worse: number;
  unchanged: number;
  increasing: number;
  decreasing: number;
  unavailable: number;
}

/**
 * Trend counts for one area across the topic's published indicators. England counts every
 * indicator, and another area counts only the indicators with at least one value for that area.
 */
export async function getTopicTrendSummary(
  db: DatabaseReader,
  views: ViewSet,
  slug: string,
  areaCode = ENGLAND_AREA_CODE,
): Promise<TopicTrendSummary> {
  const {
    indicator: publishedIndicator,
    indicatorTopic: publishedIndicatorTopic,
    topic: publishedTopic,
  } = views;
  const entries = await db
    .select({ id: publishedIndicator.id, polarity: publishedIndicator.polarity })
    .from(publishedIndicatorTopic)
    .innerJoin(publishedTopic, eq(publishedIndicatorTopic.topicId, publishedTopic.id))
    .innerJoin(publishedIndicator, eq(publishedIndicatorTopic.indicatorId, publishedIndicator.id))
    .where(eq(publishedTopic.slug, slug));
  const directions = await indicatorTrendDirections(
    db,
    views,
    entries.map(({ id }) => id),
    areaCode,
  );
  const counted =
    areaCode === ENGLAND_AREA_CODE ? entries : entries.filter(({ id }) => directions.has(id));
  const summary: TopicTrendSummary = {
    total: counted.length,
    better: 0,
    worse: 0,
    unchanged: 0,
    increasing: 0,
    decreasing: 0,
    unavailable: 0,
  };
  for (const { id, polarity } of counted) {
    const direction = directions.get(id);
    if (!direction) summary.unavailable++;
    else if (direction === 'right') summary.unchanged++;
    else if (polarity === 'higher-is-better' || polarity === 'lower-is-better') {
      const better = (direction === 'up') === (polarity === 'higher-is-better');
      if (better) summary.better++;
      else summary.worse++;
    } else if (direction === 'up') summary.increasing++;
    else summary.decreasing++;
  }
  return summary;
}
