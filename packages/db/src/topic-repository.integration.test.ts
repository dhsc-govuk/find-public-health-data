import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { Database } from './client.ts';
import {
  IMPORTED_INDICATOR_TEAM_ID,
  indicator,
  indicatorVersion,
  indicatorVersionSubtopic,
  indicatorVersionTopic,
  publishedViews,
  SYSTEM_USER_IDS,
  subtopic,
  type TopicRecord,
  topic,
  topicContent,
  topicHighlight,
  topicSlug,
} from './schema.ts';
import { apiLogin, createTestDb, type TestDb } from './testing.ts';
import {
  getTopicBySlug,
  getTopicContent,
  listTopicHighlights,
  listTopicSubtopics,
  listTopics,
} from './topic-repository.ts';

let testDb: TestDb;
let db: Database;

const zebra: TopicRecord = {
  id: '00000000-0000-7000-8000-000000000003',
  slug: 'zebra-topic',
  title: 'Zebra topic',
  description: 'Should sort last.',
};

const apple: TopicRecord = {
  id: '00000000-0000-7000-8000-000000000004',
  slug: 'apple-topic',
  title: 'Apple topic',
  description: 'Should sort first.',
};

const hidden = {
  draft: {
    id: '00000000-0000-7000-8000-000000000005',
    slug: 'draft-topic',
    title: 'Draft topic',
    description: 'Not published yet.',
  },
  retired: {
    id: '00000000-0000-7000-8000-000000000006',
    slug: 'retired-topic',
    title: 'Retired topic',
    description: 'Published, then retired.',
  },
};

// Seeded once for the whole file so no describe depends on another having run first.
beforeAll(async () => {
  testDb = await createTestDb();
  db = testDb.db;
  await db.insert(topic).values(
    [zebra, apple].map((record) => ({
      ...record,
      publishedAt: new Date(),
      createdBy: SYSTEM_USER_IDS.testSeed,
      updatedBy: SYSTEM_USER_IDS.testSeed,
    })),
  );
  // A draft and a retired topic, which the public site never shows.
  await db.insert(topic).values(
    [
      { ...hidden.draft, publishedAt: null, retiredAt: null },
      { ...hidden.retired, publishedAt: new Date(), retiredAt: new Date() },
    ].map((record) => ({
      ...record,
      createdBy: SYSTEM_USER_IDS.testSeed,
      updatedBy: SYSTEM_USER_IDS.testSeed,
    })),
  );
  // Zebra was called Striped topic before a rename. Its current slug is left unrecorded, as a
  // fixture that inserts a topic directly leaves it, and is still found.
  await db.insert(topicSlug).values({ slug: 'striped-topic', topicId: zebra.id });
});

afterAll(async () => {
  await testDb.drop();
});

describe('listTopics', () => {
  it('orders topics alphabetically by title', async () => {
    const titles = (await listTopics(db, publishedViews)).map((row) => row.title);

    expect(titles).toEqual(['Apple topic', 'Zebra topic']);
  });

  it('returns the full row, timestamps included', async () => {
    const found = (await listTopics(db, publishedViews)).find((row) => row.slug === 'zebra-topic');

    expect(found).toMatchObject({
      id: zebra.id,
      slug: 'zebra-topic',
      title: 'Zebra topic',
      description: 'Should sort last.',
    });
    expect(found?.createdAt).toBeInstanceOf(Date);
    expect(found?.updatedAt).toBeInstanceOf(Date);
  });
});

describe('getTopicBySlug', () => {
  it('returns the topic matching the given slug', async () => {
    const found = await getTopicBySlug(db, publishedViews, 'zebra-topic');

    expect(found).toMatchObject({
      id: zebra.id,
      slug: 'zebra-topic',
      title: 'Zebra topic',
      description: 'Should sort last.',
    });
  });

  it('returns the topic for a slug it carried before a rename', async () => {
    const found = await getTopicBySlug(db, publishedViews, 'striped-topic');

    expect(found).toMatchObject({ id: zebra.id, slug: 'zebra-topic' });
  });

  it('returns undefined for an unknown slug', async () => {
    expect(await getTopicBySlug(db, publishedViews, 'no-such-topic')).toBeUndefined();
  });
});

const NO_CONTENT = {
  officialStatistics: null,
  reports: null,
  regionalAndLocal: null,
  otherInformation: null,
};

describe('getTopicContent', () => {
  it("reads the topic's page content", async () => {
    await db.insert(topicContent).values({
      topicId: zebra.id,
      officialStatistics: '- [Zebra release](https://example.com/zebra)',
      otherInformation: 'More about zebras.',
    });

    expect(await getTopicContent(db, publishedViews, 'zebra-topic')).toEqual({
      ...NO_CONTENT,
      officialStatistics: '- [Zebra release](https://example.com/zebra)',
      otherInformation: 'More about zebras.',
    });
  });

  it('reads a topic without page content as empty', async () => {
    expect(await getTopicContent(db, publishedViews, 'apple-topic')).toEqual(NO_CONTENT);
  });
});

describe('a topic that is not live', () => {
  /** An indicator published in the topic and one of its sub-topics, as live as it gets. */
  async function publishedIn(topicId: string) {
    const [sub] = await db
      .insert(subtopic)
      .values({ topicId, slug: `in-${topicId.slice(-4)}`, title: 'Sub-topic' })
      .returning();
    const [identity] = await db
      .insert(indicator)
      .values({ teamId: IMPORTED_INDICATOR_TEAM_ID })
      .returning();
    if (!sub || !identity) throw new Error('Fixture missing');
    const [version] = await db
      .insert(indicatorVersion)
      .values({
        indicatorId: identity.id,
        name: `Indicator in ${topicId}`,
        slug: `indicator-in-${topicId}`,
        status: 'published',
        publishedAt: new Date(),
        createdBy: SYSTEM_USER_IDS.testSeed,
        updatedBy: SYSTEM_USER_IDS.testSeed,
      })
      .returning();
    if (!version) throw new Error('Version fixture missing');
    await db.insert(indicatorVersionTopic).values({ topicId, indicatorVersionId: version.id });
    await db
      .insert(indicatorVersionSubtopic)
      .values({ topicId, subtopicId: sub.id, indicatorVersionId: version.id });
    return identity.id;
  }

  it.each(Object.entries(hidden))(
    'leaves a %s topic, its slugs, sub-topics, indicator links and page content out of the public views',
    async (_status, record) => {
      await db.insert(topicSlug).values({ slug: `old-${record.slug}`, topicId: record.id });
      const indicatorId = await publishedIn(record.id);
      await db.insert(topicHighlight).values({ topicId: record.id, indicatorId });
      await db.insert(topicContent).values({ topicId: record.id, reports: 'A hidden report.' });
      const {
        indicatorSubtopic,
        indicatorTopic,
        topicContent: contents,
        topicSlug: slugs,
      } = publishedViews;

      expect((await listTopics(db, publishedViews)).map(({ id }) => id)).not.toContain(record.id);
      expect(await getTopicBySlug(db, publishedViews, record.slug)).toBeUndefined();
      expect(await getTopicBySlug(db, publishedViews, `old-${record.slug}`)).toBeUndefined();
      expect(await listTopicSubtopics(db, publishedViews, record.slug)).toEqual([]);
      expect(await db.$count(slugs, eq(slugs.topicId, record.id))).toBe(0);
      expect(await db.$count(indicatorTopic, eq(indicatorTopic.indicatorId, indicatorId))).toBe(0);
      expect(
        await db.$count(indicatorSubtopic, eq(indicatorSubtopic.indicatorId, indicatorId)),
      ).toBe(0);
      expect(await listTopicHighlights(db, publishedViews, record.slug)).toEqual([]);
      expect(await db.$count(contents, eq(contents.topicId, record.id))).toBe(0);
      expect(await getTopicContent(db, publishedViews, record.slug)).toEqual(NO_CONTENT);
    },
  );

  it('shows everything again once the topic is live', async () => {
    const indicatorId = await publishedIn(zebra.id);
    const { indicatorTopic } = publishedViews;

    expect(await db.$count(indicatorTopic, eq(indicatorTopic.indicatorId, indicatorId))).toBe(1);
    expect(await listTopicSubtopics(db, publishedViews, zebra.slug)).toHaveLength(1);
  });
});

describe('listTopicHighlights', () => {
  const topicId = apple.id;

  /** An indicator called `name`, with its published version, and a draft, in or out of Apple. */
  async function indicatorCalled(
    name: string,
    { published, draft = false }: { published: boolean; draft?: boolean },
  ) {
    const [identity] = await db
      .insert(indicator)
      .values({ teamId: IMPORTED_INDICATOR_TEAM_ID })
      .returning();
    if (!identity) throw new Error('Fixture missing');
    const version = async (status: 'published' | 'draft') => {
      const [row] = await db
        .insert(indicatorVersion)
        .values({
          indicatorId: identity.id,
          name,
          slug: `${name.toLowerCase().replaceAll(' ', '-')}-${status}`,
          status,
          publishedAt: status === 'published' ? new Date() : null,
          createdBy: SYSTEM_USER_IDS.testSeed,
          updatedBy: SYSTEM_USER_IDS.testSeed,
        })
        .returning();
      if (!row) throw new Error('Version fixture missing');
      return row.id;
    };
    const publishedId = await version('published');
    if (published) {
      await db.insert(indicatorVersionTopic).values({ topicId, indicatorVersionId: publishedId });
    }
    if (draft) {
      const draftId = await version('draft');
      await db.insert(indicatorVersionTopic).values({ topicId, indicatorVersionId: draftId });
    }
    await db.insert(topicHighlight).values({ topicId, indicatorId: identity.id });
    return identity.shortId;
  }

  it("lists the topic's highlighted indicators by name, and only those its published version has", async () => {
    const zinc = await indicatorCalled('Highlighted zinc', { published: true });
    const apples = await indicatorCalled('Highlighted apples', { published: true });
    // A topic only an open update gives the indicator is not live yet, so nor is its highlight.
    await indicatorCalled('Highlighted in draft only', { published: false, draft: true });

    expect(await listTopicHighlights(db, publishedViews, apple.slug)).toEqual([apples, zinc]);
  });
});

describe('the topic read surface', () => {
  // Only the shared read grant: internal_api's write grants are asserted alongside the writes,
  // in @fphd/internal-api-features.
  const apiLogins = [apiLogin('public_api'), apiLogin('internal_api')];

  it.each(apiLogins)(
    'lets $user select topics and their slugs through the published views',
    async (login) => {
      const client = testDb.connect({ login });

      try {
        await expect(client`SELECT * FROM published.topic`).resolves.toBeDefined();
        await expect(client`SELECT * FROM published.topic_slug`).resolves.toBeDefined();
        await expect(client`SELECT * FROM published.topic_highlight`).resolves.toBeDefined();
        await expect(client`SELECT * FROM published.topic_content`).resolves.toBeDefined();
      } finally {
        await client.end();
      }
    },
  );
});
