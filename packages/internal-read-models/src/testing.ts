import { createTestDb, type TestDb } from '@fphd/db/testing';
import { sql } from 'drizzle-orm';

import { READ_MODEL_TABLES } from './read-models.ts';

/**
 * The SQL for the seeded indicators with rows in available_data, observation_range and
 * observation_series, so a change to any of them shows.
 */
export const indicatorsInEveryReadModel = sql`
  SELECT indicator_id AS id FROM observation_range
  INTERSECT SELECT indicator_id FROM available_data
  INTERSECT SELECT indicator_id FROM observation_series
`;

/**
 * A copy of the seed with only `publishedCount` indicators left published: those with the fewest
 * observations among the ones `indicatorsInEveryReadModel` names. The others become drafts, keeping
 * their observations, and lose their read-model rows.
 *
 * A whole rebuild over the seed takes over 20 seconds locally and close to a minute on CI. Over
 * this copy it does the same work for fewer indicators, so a test that runs one stays well inside
 * the timeout. Unpublishing relies on every seeded indicator holding a single version: one with a
 * second version, published or not, would break the one-unpublished-version index.
 */
export async function createLightTestDb(publishedCount: number): Promise<TestDb> {
  const copy = await createTestDb({ template: 'seeded' });
  try {
    await copy.db.transaction(async (tx) => {
      await tx.execute(sql`
        UPDATE indicator_version SET status = 'draft', published_at = NULL
        WHERE status = 'published' AND indicator_id NOT IN (
          SELECT indicator_id FROM observation
          WHERE indicator_id IN (${indicatorsInEveryReadModel})
          GROUP BY indicator_id
          ORDER BY count(*), indicator_id
          LIMIT ${publishedCount}
        )
      `);
      for (const table of READ_MODEL_TABLES) {
        await tx.execute(sql`
          DELETE FROM ${sql.identifier(table)}
          WHERE indicator_id NOT IN (SELECT indicator_id FROM current_published_version)
        `);
      }
      const [kept] = (await tx.execute(
        sql`SELECT count(*)::int AS count FROM current_published_version`,
      )) as unknown as { count: number }[];
      if (kept?.count !== publishedCount) {
        throw new Error(
          `The seed has ${kept?.count ?? 0} indicators to keep published, not ${publishedCount}`,
        );
      }
    });
  } catch (error) {
    await copy.drop();
    throw error;
  }
  return copy;
}
