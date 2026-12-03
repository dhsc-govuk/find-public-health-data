import type {
  BaselineManifest,
  DataMigrationRelationships,
} from '@fphd/db-operations/data-migration-contract';
import { describe, expect, it } from 'vitest';

import { isSeedArea, isSeedPeriod, seedRelationships, seedSource } from './seed-selection.ts';

describe('isSeedArea', () => {
  it('keeps England whatever its group', () => {
    expect(isSeedArea({ code: 'E92000001', isCurrent: true }, null)).toBe(true);
  });

  it('keeps current areas of the kept groups', () => {
    expect(isSeedArea({ code: 'E06000001', isCurrent: true }, 'Local authorities')).toBe(true);
    expect(isSeedArea({ code: 'E06000001', isCurrent: false }, 'Local authorities')).toBe(false);
  });

  it('drops areas of other groups and areas with no group', () => {
    expect(
      isSeedArea({ code: 'E02000001', isCurrent: true }, 'Middle layer super output areas'),
    ).toBe(false);
    expect(isSeedArea({ code: 'E02000001', isCurrent: true }, null)).toBe(false);
  });
});

describe('isSeedPeriod', () => {
  it('keeps periods starting in or after the first kept year', () => {
    expect(isSeedPeriod({ shortId: 1, fromYear: 2015 }, '2015-01-01')).toBe(true);
    expect(isSeedPeriod({ shortId: 1, fromYear: 2015 }, '2014-04-01')).toBe(false);
  });

  it('keeps every period of an indicator with no first year', () => {
    expect(isSeedPeriod({ shortId: 1 }, '1901-01-01')).toBe(true);
  });
});

describe('seedRelationships', () => {
  it('keeps only the relationships of the given indicators', () => {
    const topic = '019f93b8-2b47-75d0-b03a-edc56969334f';
    const subtopic = '01a15bd8-dac0-7004-9175-39ef2b2888fe';
    const classification = '01a0edef-f609-758f-8890-c2d9a81ec617';
    const relationships: DataMigrationRelationships = {
      indicators: [1, 2, 3],
      areaContextIndicators: [2, 3],
      indicatorTopics: [
        { topicId: topic, fingertipsId: 1 },
        { topicId: topic, fingertipsId: 3 },
      ],
      indicatorSubtopics: [
        { topicId: topic, subtopicId: subtopic, fingertipsId: 1 },
        { topicId: topic, subtopicId: subtopic, fingertipsId: 3 },
      ],
      indicatorDataUpdatedAt: { '1': '2026-01-01T00:00:00', '3': null },
      indicatorClassifications: [
        { fingertipsId: 1, classificationId: classification },
        { fingertipsId: 3, classificationId: classification },
      ],
    };

    expect(seedRelationships(relationships, [1, 2])).toEqual({
      indicators: [1, 2],
      areaContextIndicators: [2],
      indicatorTopics: [{ topicId: topic, fingertipsId: 1 }],
      indicatorSubtopics: [{ topicId: topic, subtopicId: subtopic, fingertipsId: 1 }],
      indicatorDataUpdatedAt: { '1': '2026-01-01T00:00:00' },
      indicatorClassifications: [{ fingertipsId: 1, classificationId: classification }],
    });
  });
});

describe('seedSource', () => {
  const source: BaselineManifest['source'] = {
    system: 'fingertips',
    environment: 'live',
    database: 'source',
    snapshot_at: '2026-11-28T11:50:41.452Z',
    cutoff_at: '2026-11-28T11:50:41.452Z',
  };

  it('keeps the provenance of the given indicators only', () => {
    const metadata = (indicator_id: number) => ({
      indicator_id,
      profile_id: 10,
      name: `Indicator ${indicator_id}`,
      frequency: null,
      structured_frequency: null,
    });

    expect(seedSource({ ...source, profile_metadata: [metadata(1), metadata(3)] }, [1, 2])).toEqual(
      { ...source, profile_metadata: [metadata(1)] },
    );
  });

  it('adds no provenance lists the package does not have', () => {
    expect(seedSource(source, [1])).toEqual(source);
  });
});
