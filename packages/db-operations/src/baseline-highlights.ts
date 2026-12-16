import type postgres from 'postgres';

/**
 * The indicators Diabetes highlights, by short id. They were listed in the public API's code
 * before highlights were chosen on the topic's Indicators tab. The seed holds 241 and 93995.
 */
const DIABETES_TOPIC_ID = '019f93b8-2b47-75d0-b03a-edb8e3fdd4b8';
const DIABETES_HIGHLIGHTS = [241, 93995, 94262, 94273];

/**
 * Highlights Diabetes's indicators, each that its published version tags to Diabetes. A baseline
 * loads a database whose indicators, and so whose highlights, were emptied, so it sets them again;
 * an incremental package leaves the highlights admins chose alone. Migration 0121 does the same
 * once for a database that already holds the indicators.
 */
export async function applyBaselineHighlights(tx: postgres.TransactionSql): Promise<void> {
  await tx`
    INSERT INTO topic_highlight (topic_id, indicator_id)
    SELECT it.topic_id, i.id
    FROM indicator i
    JOIN current_published_version cpv ON cpv.indicator_id = i.id
    JOIN indicator_version_topic it
      ON it.indicator_version_id = cpv.id AND it.topic_id = ${DIABETES_TOPIC_ID}
    WHERE i.short_id = ANY(${DIABETES_HIGHLIGHTS})
    ON CONFLICT DO NOTHING
  `;
}
