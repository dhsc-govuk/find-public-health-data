import { auditEntriesFor, createTestDb, type TestDb } from '@fphd/db/testing';
import type postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { type DataProviderRecord, upsertDataProviders } from './data-provider-core-data.ts';

describe('the committed core data and seed', () => {
  let testDb: TestDb;
  let sql: postgres.Sql;

  beforeAll(async () => {
    testDb = await createTestDb({ template: 'seeded' });
    sql = testDb.sql;
  });

  afterAll(async () => {
    await testDb.drop();
  });

  it('give each seeded version the providers and sources its Fingertips sources map to', async () => {
    const rows = await sql<{ part: string; provider: string; source: string | null }[]>`
      SELECT s.part, p.name AS provider, ps.name AS source
      FROM indicator_version_source s
      JOIN indicator_version v ON v.id = s.indicator_version_id
      JOIN indicator i ON i.id = v.indicator_id
      JOIN data_provider p ON p.id = s.provider_id
      LEFT JOIN data_provider_source ps ON ps.id = s.source_id
      WHERE i.short_id = 94194
      ORDER BY s.part DESC, s.position
    `;

    // Fingertips names one source, "Hospital Episode Statistics (HES), Admitted Patient Care (APC)".
    expect(rows).toEqual([
      {
        part: 'numerator',
        provider: 'NHS England (NHSE)',
        source: 'Hospital Episode Statistics (HES)',
      },
      { part: 'numerator', provider: 'NHS England (NHSE)', source: 'Admitted Patient Care (APC)' },
      {
        part: 'denominator',
        provider: 'Office for National Statistics (ONS)',
        source: 'Mid-year population estimates',
      },
    ]);
  });

  it('give a count no denominator where Fingertips says it has none', async () => {
    const rows = await sql<{ part: string }[]>`
      SELECT s.part FROM indicator_version_source s
      JOIN indicator_version v ON v.id = s.indicator_version_id
      JOIN indicator i ON i.id = v.indicator_id
      WHERE i.short_id = 92708
    `;

    expect(rows).toEqual([{ part: 'numerator' }]);
  });
});

describe('upsertDataProviders', () => {
  let testDb: TestDb;
  let sql: postgres.Sql;

  const provider: DataProviderRecord = {
    id: '01a0d858-9885-764e-8d53-6826aec67001',
    name: 'Office for National Statistics (ONS)',
    sources: [{ id: '01a0d858-9885-764e-8d53-6826aec67002', name: 'Live births' }],
  };

  beforeAll(async () => {
    testDb = await createTestDb();
    sql = testDb.sql;
  });

  afterAll(async () => {
    await testDb.drop();
  });

  it('inserts, leaves an unchanged row alone, rewrites a changed one and reports strays', async () => {
    const { db } = testDb;
    const [stray] = await sql<{ id: string }[]>`
      INSERT INTO data_provider (name) VALUES ('A provider no file lists') RETURNING id
    `;

    const first = await upsertDataProviders(db, [provider]);
    const again = await upsertDataProviders(db, [provider]);
    const renamed = await upsertDataProviders(db, [
      { ...provider, sources: [{ id: '01a0d858-9885-764e-8d53-6826aec67002', name: 'Births' }] },
    ]);

    expect(first).toMatchObject({
      providers: { inserted: 1, updated: 0, unchanged: 0 },
      sources: { inserted: 1, updated: 0, unchanged: 0 },
    });
    expect(again).toMatchObject({
      providers: { inserted: 0, updated: 0, unchanged: 1 },
      sources: { inserted: 0, updated: 0, unchanged: 1 },
    });
    expect(renamed).toMatchObject({
      providers: { inserted: 0, updated: 0, unchanged: 1 },
      sources: { inserted: 0, updated: 1, unchanged: 0 },
    });
    expect(renamed.orphaned).toEqual([{ id: stray?.id, name: 'A provider no file lists' }]);
    expect(await auditEntriesFor(db, provider.id)).toEqual([]);
    expect(await auditEntriesFor(db, '01a0d858-9885-764e-8d53-6826aec67002')).toEqual([]);
  });

  it('touches updated_at only on a row it rewrites', async () => {
    const { db } = testDb;
    const stamps = async () => sql<{ id: string; stamp: number }[]>`
      SELECT id, extract(epoch FROM updated_at)::float8 AS stamp
      FROM data_provider WHERE id = ${provider.id}
      UNION ALL
      SELECT id, extract(epoch FROM updated_at)::float8
      FROM data_provider_source WHERE provider_id = ${provider.id}
      ORDER BY id
    `;
    await upsertDataProviders(db, [provider]);
    const [providerBefore, sourceBefore] = await stamps();

    await upsertDataProviders(db, [
      { ...provider, sources: [{ id: '01a0d858-9885-764e-8d53-6826aec67002', name: 'Deaths' }] },
    ]);
    const [providerAfter, sourceAfter] = await stamps();

    expect(providerAfter?.stamp).toBe(providerBefore?.stamp);
    expect(sourceAfter?.stamp).toBeGreaterThan(sourceBefore?.stamp ?? Number.POSITIVE_INFINITY);
  });
});
