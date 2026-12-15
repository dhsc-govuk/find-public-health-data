import { type Database, schema } from '@fphd/db';
import { auditEntriesFor, createTestDb, type TestDb } from '@fphd/db/testing';
import { eq, getTableColumns, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { insertTopics } from './topic-import.ts';

const { SYSTEM_USER_IDS, topic, topicSlug } = schema;

let testDb: TestDb;
let db: Database;

beforeAll(async () => {
  testDb = await createTestDb();
  db = testDb.db;
});

afterAll(async () => {
  await testDb.drop();
});

const topicA: schema.TopicRecord = {
  id: '00000000-0000-4000-8000-000000000001',
  slug: 'topic-a',
  title: 'Topic A',
  description: 'The first topic.',
};

const topicB: schema.TopicRecord = {
  id: '00000000-0000-4000-8000-000000000002',
  slug: 'topic-b',
  title: 'Topic B',
  description: 'The second topic.',
};

async function slugsOf(id: string): Promise<string[]> {
  const rows = await db
    .select({ slug: topicSlug.slug })
    .from(topicSlug)
    .where(eq(topicSlug.topicId, id))
    .orderBy(topicSlug.slug);
  return rows.map(({ slug }) => slug);
}

async function requireRow(id: string) {
  const rows = await db
    .select({
      ...getTableColumns(topic),
      // Drizzle maps timestamptz to a millisecond-precision JS Date; the ::text form keeps
      // postgres's microseconds, so timestamp assertions can't alias across a fast run.
      updatedAtText: sql<string>`${topic.updatedAt}::text`,
    })
    .from(topic)
    .where(eq(topic.id, id));
  const row = rows[0];
  if (!row) {
    throw new Error(`No topic row found for id ${id}`);
  }
  return row;
}

describe('topics import (integration)', () => {
  it('inserts every row on a fresh import', async () => {
    const { summary, orphaned } = await insertTopics(db, [topicA, topicB]);

    expect(summary).toEqual({ inserted: 2, updated: 0, unchanged: 0 });
    expect(orphaned).toEqual([]);

    const rows = await db.select().from(topic);
    expect(rows).toHaveLength(2);
  });

  it('records nothing in the audit log for the topics it inserts', async () => {
    expect(await auditEntriesFor(db, topicA.id)).toEqual([]);
  });

  it('writes the rows as the core data import', async () => {
    const rows = await db
      .select({ createdBy: topic.createdBy, updatedBy: topic.updatedBy })
      .from(topic);

    expect(rows).toEqual([
      { createdBy: SYSTEM_USER_IDS.coreDataImport, updatedBy: SYSTEM_USER_IDS.coreDataImport },
      { createdBy: SYSTEM_USER_IDS.coreDataImport, updatedBy: SYSTEM_USER_IDS.coreDataImport },
    ]);
  });

  it('publishes the topics it inserts, which are live on the public site at once', async () => {
    const rows = await db
      .select({ publishedAt: topic.publishedAt, retiredAt: topic.retiredAt })
      .from(topic);

    expect(rows).toEqual([
      { publishedAt: expect.any(Date), retiredAt: null },
      { publishedAt: expect.any(Date), retiredAt: null },
    ]);
  });

  it('is idempotent on a re-run, leaving updated_at untouched', async () => {
    const before = await requireRow(topicA.id);

    const { summary } = await insertTopics(db, [topicA, topicB]);

    expect(summary).toEqual({ inserted: 0, updated: 0, unchanged: 2 });

    const after = await requireRow(topicA.id);
    expect(after.updatedAtText).toBe(before.updatedAtText);
  });

  it('leaves a topic already there as an admin left it, name and slug alike', async () => {
    await db
      .update(topic)
      .set({
        title: 'Topic A Renamed',
        slug: 'topic-a-renamed',
        updatedBy: SYSTEM_USER_IDS.testSeed,
      })
      .where(eq(topic.id, topicA.id));
    const before = await requireRow(topicA.id);

    const { summary, kept } = await insertTopics(db, [
      { ...topicA, title: 'Topic A Imported', slug: 'topic-a-imported' },
      topicB,
    ]);

    expect(kept).toMatchObject([{ id: topicA.id, title: 'Topic A Renamed' }]);
    expect(summary).toEqual({ inserted: 0, updated: 0, unchanged: 2 });

    const after = await requireRow(topicA.id);
    expect(after).toMatchObject({
      title: 'Topic A Renamed',
      slug: 'topic-a-renamed',
      updatedBy: SYSTEM_USER_IDS.testSeed,
    });
    expect(after.updatedAtText).toBe(before.updatedAtText);
  });

  it('records no slug from the file for a topic already there', async () => {
    expect(await slugsOf(topicA.id)).toEqual(['topic-a']);
  });

  it('inserts a new topic alongside the ones already there and records its slug', async () => {
    const topicC: schema.TopicRecord = {
      id: '00000000-0000-4000-8000-000000000003',
      slug: 'topic-c',
      title: 'Topic C',
      description: 'The third topic.',
    };

    const { summary } = await insertTopics(db, [topicA, topicB, topicC]);

    expect(summary).toEqual({ inserted: 1, updated: 0, unchanged: 2 });
    expect((await requireRow(topicC.id)).title).toBe('Topic C');
    expect(await slugsOf(topicC.id)).toEqual(['topic-c']);

    await db.delete(topicSlug).where(eq(topicSlug.topicId, topicC.id));
    await db.delete(topic).where(eq(topic.id, topicC.id));
  });

  it('stops at a new topic whose slug another topic carried before, inserting nothing', async () => {
    const takesOldSlug: schema.TopicRecord = {
      id: '00000000-0000-4000-8000-000000000004',
      slug: 'topic-a',
      title: 'Topic D',
      description: 'Would take an old address.',
    };

    await expect(insertTopics(db, [topicA, topicB, takesOldSlug])).rejects.toThrow(
      'Topic slugs another topic has carried: topic-a',
    );

    expect(await db.select().from(topic).where(eq(topic.id, takesOldSlug.id))).toEqual([]);
  });

  it('reports a row missing from the file without deleting it', async () => {
    const { id, slug, title, description } = await requireRow(topicA.id);

    const { orphaned } = await insertTopics(db, [topicB]);

    expect(orphaned).toEqual([{ id, slug, title, description }]);

    // Left in place, not deleted.
    await expect(requireRow(topicA.id)).resolves.toBeDefined();
  });
});
