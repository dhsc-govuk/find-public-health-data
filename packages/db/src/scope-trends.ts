import { ENGLAND_AREA_CODE } from '@fphd/utils/observation-series';
import { and, eq, inArray } from 'drizzle-orm';
import type { DatabaseReader } from './client.ts';
import { indicatorTrendDirections } from './indicator-trends.ts';
import type { ViewSet } from './schema/index.ts';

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
 * Trend counts for one area across the scope's published indicators. England counts every
 * indicator, and another area counts only the indicators with at least one value for that area.
 */
export async function getScopeTrendSummary(
  db: DatabaseReader,
  views: ViewSet,
  slug: string,
  scope: 'topic' | 'framework',
  areaCode = ENGLAND_AREA_CODE,
): Promise<TopicTrendSummary> {
  const { indicator, indicatorTopic, topic, classification, indicatorClassification } = views;
  const membership =
    scope === 'topic'
      ? db
          .select({ id: indicatorTopic.indicatorId })
          .from(indicatorTopic)
          .innerJoin(topic, eq(indicatorTopic.topicId, topic.id))
          .where(eq(topic.slug, slug))
      : db
          .select({ id: indicatorClassification.indicatorId })
          .from(indicatorClassification)
          .innerJoin(
            classification,
            eq(indicatorClassification.classificationId, classification.id),
          )
          .where(and(eq(classification.dimension, 'framework'), eq(classification.slug, slug)));
  const entries = await db
    .select({ id: indicator.id, polarity: indicator.polarity })
    .from(indicator)
    .where(inArray(indicator.id, membership));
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
