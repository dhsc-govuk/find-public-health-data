import { and, asc, eq } from 'drizzle-orm';
import type { DatabaseReader } from './client.ts';
import type { ViewSet } from './schema/index.ts';

export type Framework = ViewSet['classification']['$inferSelect'];

export function listFrameworks(db: DatabaseReader, views: ViewSet): Promise<Framework[]> {
  const { classification } = views;
  return db
    .select()
    .from(classification)
    .where(eq(classification.dimension, 'framework'))
    .orderBy(asc(classification.name));
}

export async function getFrameworkBySlug(
  db: DatabaseReader,
  views: ViewSet,
  slug: string,
): Promise<Framework | undefined> {
  const { classification } = views;
  const rows = await db
    .select()
    .from(classification)
    .where(and(eq(classification.dimension, 'framework'), eq(classification.slug, slug)));
  return rows[0];
}
