import { createRepositories } from '@fphd/db';
import { apiLogin, createTestDb, type TestDb } from '@fphd/db/testing';
import { request } from '@fphd/express/testing';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { isLonger } from './durations.ts';
import { INDICATOR_COLUMNS } from './indicators.ts';
import { snakeCase } from './names.ts';
import { expectToMatchSpec, specColumns } from './openapi.testing.ts';
import { v0Routes } from './routes.ts';

let testDb: TestDb;
let app: express.Express;

beforeAll(async () => {
  testDb = await createTestDb({ template: 'seeded' });
  // As the deployed app connects, so the grants on the views it reads are tested too.
  const db = testDb.connectDb({ login: apiLogin('public_api') });
  app = express().use(v0Routes(createRepositories(db)));
});

afterAll(async () => {
  await testDb.drop();
});

async function getJson(path: string) {
  return request(app).get(path).set('Accept', 'application/json');
}

describe('indicator groups', () => {
  it.each([
    '/v0/topics',
    '/v0/indicator-types',
    '/v0/life-stages',
    '/v0/risk-factors',
    '/v0/frameworks',
    '/v0/value-types',
    '/v0/sources',
  ])('lists %s, matching the spec', async (path) => {
    const response = await getJson(path);

    expect(response.status).toBe(200);
    expectToMatchSpec(path, 200, response.body);
  });

  it('gives every topic and subtopic a slug of its own', async () => {
    const response = await getJson('/v0/topics');
    const slugs: string[] = response.body.data.map((topic: { slug: string }) => topic.slug);

    expect(slugs.length).toBeGreaterThan(0);
    expect(slugs.length).toBe(new Set(slugs).size);
  });

  it('keeps its ETag until the data changes', async () => {
    const first = await request(app).get('/v0/topics');
    const second = await request(app)
      .get('/v0/topics')
      .set('If-None-Match', String(first.headers.etag));

    expect(second.status).toBe(304);
  });

  it('changes its ETag when a deployment imports different core data', async () => {
    const first = await request(app).get('/v0/topics');
    await testDb.sql`
      INSERT INTO core_data_version (digest) VALUES (${'0'.repeat(64)})
      ON CONFLICT (id) DO UPDATE SET digest = excluded.digest
    `;
    const second = await request(app)
      .get('/v0/topics')
      .set('If-None-Match', String(first.headers.etag));

    expect(second.status).toBe(200);
  });

  it('changes its ETag when a topic other than the latest edited is deleted', async () => {
    const first = await request(app).get('/v0/topics');
    await testDb.sql`
      WITH unused AS (
        SELECT t.id FROM topic t
        WHERE NOT EXISTS (SELECT 1 FROM subtopic s WHERE s.topic_id = t.id)
          AND NOT EXISTS (SELECT 1 FROM indicator_version_topic v WHERE v.topic_id = t.id)
        ORDER BY t.updated_at LIMIT 1
      ), slugs AS (
        DELETE FROM topic_slug WHERE topic_id IN (SELECT id FROM unused)
      )
      DELETE FROM topic WHERE id IN (SELECT id FROM unused)
    `;
    const second = await request(app)
      .get('/v0/topics')
      .set('If-None-Match', String(first.headers.etag));

    expect(second.status).toBe(200);
  });

  it('changes its ETag when a live-data package is applied', async () => {
    const first = await request(app).get('/v0/topics');
    await testDb.sql`
      INSERT INTO data_migration (id, kind, package_sha256, source_snapshot_at, source_cutoff_at,
        applied_at, table_changes)
      VALUES ('test-increment', 'incremental', ${'0'.repeat(64)}, now(), now(),
        now() + interval '1 day', '{}')
    `;
    const second = await request(app)
      .get('/v0/topics')
      .set('If-None-Match', String(first.headers.etag));

    expect(second.status).toBe(200);
  });
});

describe('GET /v0/dimensions', () => {
  it('matches the spec, and every dimension and scheme it lists can be looked up', async () => {
    const list = await getJson('/v0/dimensions');

    expect(list.status).toBe(200);
    expectToMatchSpec('/v0/dimensions', 200, list.body);
    const slugs: string[] = list.body.data.map((dimension: { slug: string }) => dimension.slug);
    expect(slugs).toContain('sex');

    for (const slug of slugs) {
      const detail = await getJson(`/v0/dimensions/${slug}`);
      expect(detail.status).toBe(200);
      expectToMatchSpec('/v0/dimensions/{dimension}', 200, detail.body);

      for (const scheme of detail.body.schemes as { slug: string }[]) {
        const found = await getJson(`/v0/dimensions/${slug}/schemes/${scheme.slug}`);
        expect(found.status).toBe(200);
        expectToMatchSpec('/v0/dimensions/{dimension}/schemes/{scheme}', 200, found.body);
      }
    }
  });

  it('names sex m and f only', async () => {
    const response = await getJson('/v0/dimensions/sex');

    expect(response.body.values.map((value: { slug: string }) => value.slug).sort()).toEqual([
      'f',
      'm',
    ]);
  });
});

describe('areas', () => {
  it('lists area types that match the spec', async () => {
    const response = await getJson('/v0/area-types');

    expectToMatchSpec('/v0/area-types', 200, response.body);
    expect(response.body.data.map((type: { slug: string }) => type.slug)).toContain('regions');
  });

  it("lists today's counties without Northamptonshire, and 2020's with it", async () => {
    const today = await getJson('/v0/areas?area_type=counties-and-unitary-authorities');
    const in2020 = await getJson(
      '/v0/areas?area_type=counties-and-unitary-authorities&boundaries=2020',
    );
    const codes = (response: typeof today) =>
      response.body.data.map((area: { code: string }) => area.code);

    expectToMatchSpec('/v0/areas', 200, today.body);
    expect(codes(today)).toContain('E06000063');
    expect(codes(today)).not.toContain('E10000021');
    expect(codes(in2020)).toContain('E10000021');
    expect(codes(in2020)).not.toContain('E06000063');
  });

  it('lists a closed GP practice with no end date for earlier dates, but not today', async () => {
    const [closed] = await testDb.sql<{ code: string; name: string }[]>`
      SELECT a.code, a.name FROM area a
      JOIN area_type t ON t.id = a.area_type_id
      WHERE t.name = 'GPs' AND NOT a.is_current AND a.valid_to IS NULL
      ORDER BY a.code LIMIT 1
    `;
    if (!closed) throw new Error('The seed has no closed GP practice without an end date');
    const search = `area_type=gp-practices&q=${encodeURIComponent(closed.code)}`;

    const today = await getJson(`/v0/areas?${search}`);
    const in2015 = await getJson(`/v0/areas?${search}&boundaries=2015`);

    expect(today.body.data).toEqual([]);
    expect(in2015.body.data.map((area: { code: string }) => area.code)).toEqual([closed.code]);
  });

  it("leaves a closed GP practice with no end date out of next year's data, but not 2015's", async () => {
    const path = '/v0/data?indicator=241&area_type=gp-practices&latest=1';
    const codes = async (boundaries: string) =>
      (await getJson(`${path}&boundaries=${boundaries}`)).body.data.map(
        (row: { area: { code: string } }) => row.area.code,
      );
    await testDb.sql`UPDATE area SET is_current = false, valid_to = NULL WHERE code = 'A81001'`;
    try {
      expect(await codes(String(new Date().getFullYear() + 1))).not.toContain('A81001');
      expect(await codes('2015')).toContain('A81001');
    } finally {
      await testDb.sql`UPDATE area SET is_current = true WHERE code = 'A81001'`;
    }
  });

  it('lists the areas an indicator has data for', async () => {
    const response = await getJson(
      '/v0/areas?indicator=108&area_type=counties-and-unitary-authorities',
    );
    const codes = response.body.data.map((area: { code: string }) => area.code);

    expectToMatchSpec('/v0/areas', 200, response.body);
    expect(codes).toContain('E06000047');
  });

  it('finds areas by name or code, codes first', async () => {
    const byName = await getJson('/v0/areas?q=durham');
    const byCode = await getJson('/v0/areas?q=E06000047');

    expect(byName.body.data.map((area: { code: string }) => area.code)).toContain('E06000047');
    expect(byCode.body.data[0].code).toBe('E06000047');
  });

  it('refuses search text of one character', async () => {
    const response = await getJson('/v0/areas?q=d');

    expect(response.status).toBe(400);
  });

  it('finds the areas within a parent', async () => {
    const response = await getJson(
      '/v0/areas?area_type=counties-and-unitary-authorities&parent=E12000001',
    );
    const codes = response.body.data.map((area: { code: string }) => area.code);

    expect(codes).toContain('E06000047');
    expect(codes).not.toContain('E10000006');
  });

  it("lists a county's statistical neighbours", async () => {
    const response = await getJson('/v0/areas/E06000047');

    expect(response.body.statistical_neighbours.model).toBe('NHS England peer groups (2024)');
    expect(response.body.statistical_neighbours.areas.length).toBeGreaterThan(0);
  });

  it('returns an area with its region and England above it', async () => {
    const response = await getJson('/v0/areas/E06000047');

    expect(response.status).toBe(200);
    expectToMatchSpec('/v0/areas/{code}', 200, response.body);
    const parents = response.body.parents.map((parent: { code: string }) => parent.code);
    expect(parents).toContain('E12000001');
    expect(parents.at(-1)).toBe('E92000001');
  });

  it('lists a unitary authority above an LSOA at both council levels, so either can be picked', async () => {
    const { areas } = createRepositories(testDb.connectDb({ login: apiLogin('public_api') }));

    const ancestors = await areas.listAncestors(['E01027798']);

    expect(ancestors.filter(({ code }) => code === 'E06000065').map(({ level }) => level)).toEqual([
      'counties-and-unitary-authorities',
      'districts-and-unitary-authorities',
    ]);
  });

  it('lists each area as its own route returns it, without its neighbours', async () => {
    const list = await getJson('/v0/areas?area_type=counties-and-unitary-authorities');

    expectToMatchSpec('/v0/areas', 200, list.body);
    for (const area of list.body.data.slice(0, 20)) {
      const { statistical_neighbours: _, ...detail } = (await getJson(`/v0/areas/${area.code}`))
        .body;
      expect(area).toEqual(detail);
    }
  });
});

describe('GET /v0/data', () => {
  // The fields as the JSON names them.
  type Row = {
    area: { code: string; type: string };
    sex: string | null;
    to_date: string;
    benchmark: { code: string | null };
    compared_to_benchmark: string | null;
    age_from: string | null;
    age_under: string | null;
  };
  const rows = async (query: string): Promise<Row[]> => {
    const response = await getJson(`/v0/data?${query}`);
    expect(response.status).toBe(200);
    expectToMatchSpec('/v0/data', 200, response.body);
    return response.body.data;
  };

  it("writes CSV with the spec's columns", async () => {
    const response = await request(app).get('/v0/data?indicator=108&area=E92000001&latest=1');

    expect(response.status).toBe(200);
    expect(response.text.split('\r\n')[0]).toBe(specColumns('DataRow').join(','));
    expect(response.text.split('\r\n').length).toBeGreaterThan(2);
  });

  it('gives the latest period only, compared with England', async () => {
    const data = await rows('indicator=108&area_type=regions&latest=1');

    expect(new Set(data.map((row) => row.to_date)).size).toBe(1);
    expect(new Set(data.map((row) => row.area.type))).toEqual(new Set(['regions']));
    expect(data.every((row) => row.benchmark.code === 'E92000001')).toBe(true);
  });

  it('compares each county with its region when asked', async () => {
    const data = await rows(
      'indicator=108&area_type=counties-and-unitary-authorities&parent=E12000001&latest=1&benchmark=regions',
    );

    expect(data.length).toBeGreaterThan(0);
    expect(data.every((row) => row.benchmark.code === 'E12000001')).toBe(true);
  });

  it('takes the latest period that has rows the filters keep', async () => {
    const latest = async () => rows('indicator=108&area=E92000001&latest=1&sex=m');
    const [newest] = await latest();
    if (!newest) throw new Error('Indicator 108 has no male rows for England in the seed');
    // Take the latest period's male rows out of the published series, as an upload without them
    // would.
    const hidden = await testDb.sql<{ id: string }[]>`
      UPDATE observation o SET is_current_series = false
      FROM area a, indicator i, observation_dimension od, dimension_value v
      WHERE a.id = o.area_id AND a.code = 'E92000001'
        AND i.id = o.indicator_id AND i.short_id = 108
        AND o.to_date = ${newest.to_date}::date
        AND od.observation_id = o.id AND v.id = od.dimension_value_id AND v.name = 'Male'
      RETURNING o.id
    `;
    try {
      const earlier = await latest();

      expect(hidden.length).toBeGreaterThan(0);
      expect(earlier.length).toBeGreaterThan(0);
      expect(new Set(earlier.map((row) => row.to_date)).size).toBe(1);
      expect(earlier.every((row) => row.to_date < newest.to_date)).toBe(true);
    } finally {
      await testDb.sql`
        UPDATE observation SET is_current_series = true
        WHERE id = ANY(${hidden.map(({ id }) => id)}::uuid[])
      `;
    }
  });

  it('keeps only persons with sex=, and males and persons with sex=m,', async () => {
    const persons = await rows('indicator=108&area=E92000001&latest=1&sex=');
    const malesAndPersons = await rows('indicator=108&area=E92000001&latest=1&sex=m,');

    expect(new Set(persons.map((row) => row.sex))).toEqual(new Set([null]));
    expect(new Set(malesAndPersons.map((row) => row.sex))).toEqual(new Set([null, 'm']));
  });

  it('adds parents with include=parents', async () => {
    const data = await rows('indicator=108&area=E06000047&include=parents&latest=1');
    const codes = new Set(data.map((row) => row.area.code));

    expect(codes).toEqual(new Set(['E06000047', 'E12000001', 'E92000001']));
  });

  it('adds the siblings of counties in different regions with include=siblings', async () => {
    const data = await rows('indicator=108&area=E06000047,E06000045&include=siblings&latest=1');
    const codes = new Set(data.map((row) => row.area.code));

    // County Durham is in the North East, Southampton in the South East.
    expect(codes).toContain('E06000001');
    expect(codes).toContain('E06000046');
  });

  it('keeps only age bands within an age range', async () => {
    const data = await rows('indicator=94194&area=E92000001&age_from=P0Y&age_under=P5Y');
    // The longest duration the API takes still lands within Postgres's dates.
    const none = await rows('indicator=94194&area=E92000001&age_from=P9999Y');

    expect(data.length).toBeGreaterThan(0);
    expect(
      data.every(
        (row) => row.age_from !== null && row.age_under !== null && !isLonger(row.age_under, 'P5Y'),
      ),
    ).toBe(true);
    expect(none).toEqual([]);
  });
});

describe('indicators', () => {
  it('lists the catalogue as summaries in JSON, matching the spec', async () => {
    const response = await getJson('/v0/indicators');

    expect(response.status).toBe(200);
    expectToMatchSpec('/v0/indicators', 200, response.body);
    expect(Object.keys(response.body.data[0])).toEqual(specColumns('IndicatorSummary'));
  });

  it("keeps exactly the indicators whose metadata lists each group's value", async () => {
    const all = await getJson('/v0/indicators');
    const details = await Promise.all(
      (all.body.data as { short_id: number }[]).map(
        async ({ short_id }) => (await getJson(`/v0/indicators/${short_id}`)).body,
      ),
    );
    const groups: Record<string, (detail: Record<string, unknown>) => string[]> = {
      topic: (detail) => detail.topics as string[],
      indicator_type: (detail) => detail.indicator_types as string[],
      life_stage: (detail) => detail.life_stages as string[],
      risk_factor: (detail) => detail.risk_factors as string[],
      framework: (detail) => detail.frameworks as string[],
      breakdown_available: (detail) => detail.breakdowns_available as string[],
      value_type: (detail) => [detail.value_type as string],
      source: (detail) => {
        const source = detail.data_source as { slug: string } | null;
        return source === null ? [] : [source.slug];
      },
      area_type: (detail) => (detail.area_types as { slug: string }[]).map(({ slug }) => slug),
    };

    for (const [param, slugsOf] of Object.entries(groups)) {
      const slugs = new Set(details.flatMap(slugsOf));
      // The seed tags no indicator with a risk factor.
      if (param !== 'risk_factor') expect(slugs.size, param).toBeGreaterThan(0);
      for (const slug of slugs) {
        const expected = details
          .filter((detail) => slugsOf(detail).includes(slug))
          .map(({ short_id }) => short_id)
          .sort((a, b) => a - b);
        const response = await getJson(`/v0/indicators?${param}=${slug}`);
        const found = (response.body.data as { short_id: number }[])
          .map(({ short_id }) => short_id)
          .sort((a, b) => a - b);

        expect(found, `${param}=${slug}`).toEqual(expected);
      }
    }
  });

  it("writes summary rows with the spec's columns in CSV", async () => {
    const response = await request(app).get('/v0/indicators?short_id=108');

    expect(INDICATOR_COLUMNS.map(snakeCase)).toEqual(specColumns('IndicatorSummary'));
    expect(response.text.split('\r\n')[0]).toBe(specColumns('IndicatorSummary').join(','));
    expect(response.text.split('\r\n')[1]).toMatch(/^108,/);
  });

  it('keeps only indicators in any value of each group, and in every group asked for', async () => {
    const [topic] = (await getJson('/v0/indicators/108')).body.topics as string[];
    if (!topic) throw new Error('Indicator 108 has no topic in the seed');

    const inTopic = await getJson(`/v0/indicators?topic=${topic},no-such-topic`);
    const inBoth = await getJson(`/v0/indicators?topic=${topic}&source=no-such-source`);

    expect(inTopic.body.data.map((entry: { short_id: number }) => entry.short_id)).toContain(108);
    expect(inBoth.body.data).toEqual([]);
  });

  it('chooses the data of the indicators in a group', async () => {
    const [topic] = (await getJson('/v0/indicators/108')).body.topics as string[];

    const response = await getJson(`/v0/data?topic=${topic}&latest=1&area_type=england`);
    const shortIds = new Set(
      response.body.data.map((row: { indicator: { short_id: number } }) => row.indicator.short_id),
    );

    expect(shortIds).toContain(108);
    expect(response.headers.link).toContain(`</v0/indicators?topic=${topic}>`);
  });

  it('keeps only indicators with data for an area or a period, or updated since a date', async () => {
    const all = await getJson('/v0/indicators');
    const forArea = await getJson('/v0/indicators?area=E06000047');
    const before1900 = await getJson('/v0/indicators?to=1899');
    const updatedInFuture = await getJson('/v0/indicators?updated_since=2999-01');

    expect(forArea.body.data.length).toBeGreaterThan(0);
    expect(forArea.body.data.length).toBeLessThanOrEqual(all.body.data.length);
    expect(before1900.body.data).toEqual([]);
    expect(updatedInFuture.body.data).toEqual([]);
  });

  it('refuses a date that does not exist', async () => {
    const response = await getJson('/v0/indicators?from=2024-02-30');

    expect(response.status).toBe(400);
    expect(response.body.invalid_params).toEqual([
      { name: 'from', reason: 'must be a date that exists, such as 2020 or 2020-04' },
    ]);
  });

  it('refuses a range that starts after it ends', async () => {
    const response = await getJson('/v0/indicators?from=2023&to=2022-12');

    expect(response.status).toBe(400);
    expect(response.body.invalid_params).toEqual([
      { name: 'from', reason: 'must not be later than to' },
    ]);
  });

  it('finds indicators by search text', async () => {
    const all = await getJson('/v0/indicators?short_id=108');
    const name: string = all.body.data[0].name;

    const found = await getJson(`/v0/indicators?q=${encodeURIComponent(name)}`);

    expect(found.body.data[0].short_id).toBe(108);
  });

  it('returns one indicator by short id or slug', async () => {
    const byShortId = await getJson('/v0/indicators/108');
    const bySlug = await getJson(`/v0/indicators/${byShortId.body.slug}`);

    expect(byShortId.status).toBe(200);
    expectToMatchSpec('/v0/indicators/{indicator}', 200, byShortId.body);
    expect(bySlug.body.short_id).toBe(108);
  });

  it('answers 404 for an identifier no indicator has', async () => {
    const response = await getJson('/v0/indicators/no-such-indicator');

    expect(response.status).toBe(404);
  });
});
