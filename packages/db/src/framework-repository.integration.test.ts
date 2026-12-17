import { VALUE_TYPE_IDS } from '@fphd/utils/value-type-and-unit';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from './client.ts';
import { getFrameworkBySlug, listFrameworks } from './framework-repository.ts';
import { listIndicatorFacets } from './indicator-repository.ts';
import { createRepositories } from './repositories.ts';
import {
  area,
  areaType,
  classification,
  dataSource,
  IMPORTED_INDICATOR_TEAM_ID,
  indicator,
  indicatorVersion,
  indicatorVersionClassification,
  indicatorVersionTopic,
  observation,
  publishedViews,
  SYSTEM_USER_IDS,
  topic,
  uploadBatch,
} from './schema/index.ts';
import { apiLogin, createTestDb, type TestDb } from './testing.ts';

let testDb: TestDb;
let db: Database;
const slug = 'framework-test';
const emptySlug = 'framework-empty';

beforeAll(async () => {
  testDb = await createTestDb();
  db = testDb.connectDb({ login: apiLogin('public_api') });
  const owner = testDb.db;
  const [framework, empty, other] = await owner
    .insert(classification)
    .values([
      { slug, dimension: 'framework', name: 'Test framework', position: 0 },
      { slug: emptySlug, dimension: 'framework', name: 'Empty framework', position: 1 },
      {
        slug: 'other-classification',
        dimension: 'population',
        name: 'Other classification',
        position: 0,
      },
    ])
    .returning();
  if (!framework || !empty || !other) throw new Error('Framework fixtures missing');
  const [subject] = await owner
    .insert(topic)
    .values({
      slug: 'test-topic',
      title: 'Test topic',
      description: 'Test',
      publishedAt: new Date('2026-01-01T00:00:00Z'),
      createdBy: SYSTEM_USER_IDS.testSeed,
      updatedBy: SYSTEM_USER_IDS.testSeed,
    })
    .returning();
  const [type] = await owner
    .insert(areaType)
    .values({ name: 'Test geography', hierarchyType: 'Administrative' })
    .returning();
  if (!subject || !type) throw new Error('Topic or geography fixture missing');
  const areas = await owner
    .insert(area)
    .values([
      { code: 'E92000001', name: 'England', areaTypeId: type.id },
      { code: 'E06000052', name: 'Cornwall', areaTypeId: type.id },
    ])
    .returning();
  for (const [index, name] of ['Increasing', 'No data', 'Draft', 'Outside'].entries()) {
    const [identity] = await owner
      .insert(indicator)
      .values({ teamId: IMPORTED_INDICATOR_TEAM_ID })
      .returning();
    const [source] = await owner
      .insert(dataSource)
      .values({ name: `${name} source` })
      .returning();
    if (!identity || !source) throw new Error('Indicator or source fixture missing');
    const [version] = await owner
      .insert(indicatorVersion)
      .values({
        indicatorId: identity.id,
        name,
        slug: name.toLowerCase().replaceAll(' ', '-'),
        status: index === 2 ? 'draft' : 'published',
        publishedAt: index === 2 ? null : new Date('2026-01-01T00:00:00Z'),
        polarity: 'higher-is-better',
        valueTypeId: VALUE_TYPE_IDS.proportion,
        dataSourceId: source.id,
        createdBy: SYSTEM_USER_IDS.testSeed,
        updatedBy: SYSTEM_USER_IDS.testSeed,
      })
      .returning();
    if (!version) throw new Error('Version fixture missing');
    await owner.insert(indicatorVersionClassification).values({
      indicatorVersionId: version.id,
      classificationId: index === 3 ? other.id : framework.id,
    });
    await owner
      .insert(indicatorVersionTopic)
      .values({ indicatorVersionId: version.id, topicId: subject.id });
    if (index !== 0) continue;
    const [batch] = await owner
      .insert(uploadBatch)
      .values({
        indicatorId: identity.id,
        indicatorVersionId: version.id,
        originalFilename: 'framework.csv',
        uploadedBy: SYSTEM_USER_IDS.testSeed,
        status: 'processed',
      })
      .returning();
    if (!batch) throw new Error('Batch fixture missing');
    await owner
      .update(indicatorVersion)
      .set({ uploadBatchId: batch.id })
      .where(eq(indicatorVersion.id, version.id));
    await owner.insert(observation).values(
      areas.flatMap(({ id: areaId }) =>
        [10, 12, 14, 16, 18].map((value, year) => ({
          indicatorId: identity.id,
          uploadBatchId: batch.id,
          areaId,
          fromDate: `${2020 + year}-01-01`,
          toDate: `${2020 + year}-12-31`,
          value,
          count: value * 100,
          denominator: 10000,
          lowerCi95: value - 0.5,
          upperCi95: value + 0.5,
          dimensionKey: '',
        })),
      ),
    );
  }
});
afterAll(async () => {
  await testDb.drop();
});

describe('framework public reads', () => {
  it('lists framework classifications including ones with no indicators', async () => {
    expect((await listFrameworks(db, publishedViews)).map(({ slug }) => slug)).toEqual([
      emptySlug,
      slug,
    ]);
  });
  it('looks up only framework classifications', async () => {
    expect(await getFrameworkBySlug(db, publishedViews, slug)).toMatchObject({
      slug,
      dimension: 'framework',
    });
    expect(await getFrameworkBySlug(db, publishedViews, 'other-classification')).toBeUndefined();
    expect(await getFrameworkBySlug(db, publishedViews, 'unknown')).toBeUndefined();
  });
  it('counts published classification membership and reuses the topic trend calculation', async () => {
    const repositories = createRepositories(db);
    expect(await repositories.frameworks.trendSummary(slug)).toEqual({
      total: 2,
      better: 1,
      worse: 0,
      unchanged: 0,
      increasing: 0,
      decreasing: 0,
      unavailable: 1,
    });
    expect(await repositories.topics.trendSummary('test-topic')).toMatchObject({
      total: 3,
      better: 1,
      unavailable: 2,
    });
    expect(await repositories.frameworks.trendSummary(slug, 'E06000052')).toMatchObject({
      total: 1,
      better: 1,
      unavailable: 0,
    });
    expect(await repositories.frameworks.trendSummary(emptySlug)).toMatchObject({
      total: 0,
      unavailable: 0,
    });
  });
  it('scopes every facet to published framework membership', async () => {
    const facets = await listIndicatorFacets(db, publishedViews, [], [slug]);
    expect(facets.sources).toEqual(['Increasing source', 'No data source']);
    expect(facets.topics).toEqual([{ slug: 'test-topic', title: 'Test topic' }]);
    expect(facets.classifications).toEqual([
      { dimension: 'framework', slug, name: 'Test framework' },
    ]);
    expect(facets.valueTypes).toEqual(['Proportion']);
    expect(await listIndicatorFacets(db, publishedViews, [], [emptySlug])).toEqual({
      topics: [],
      classifications: [],
      sources: [],
      valueTypes: [],
      yearTypes: [],
    });
  });
});
