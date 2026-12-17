import { type Database, schema } from '@fphd/db';
import { and, desc, eq, sql } from 'drizzle-orm';
import { describe, expect, vi } from 'vitest';

import {
  getIndicatorDraftState,
  getPublishedAnswers,
  type IndicatorDraftAttributes,
  updateIndicatorDraft,
} from './indicator-draft-repository.ts';
import { createDraftFromPublished } from './indicator-publish-repository.ts';
import {
  ACTOR,
  AS_ACTOR,
  ciMethodId,
  classificationIn,
  indicatorWithTwoPublications,
  newDraft,
  onsSources,
  seededRepositoryTest,
  sixteenPlus,
  storedAgeRangesOf,
  storedClassificationIdsOf,
  storedTopicIdsOf,
  underFive,
} from './indicator-repository.testing.ts';
import { indicatorTaskList } from './indicator-task-list.ts';

const {
  indicatorVersionClassification,
  indicatorVersionTopic,
  indicatorVersion,
  indicatorVersionAgeRange,
  indicatorVersionDataValue,
  indicatorVersionGoal,
  indicatorVersionResearchLink,
  indicatorVersionSource,
} = schema;

async function publishedVersionId(db: Database, indicatorId: string): Promise<string> {
  const [row] = await db
    .select({ id: indicatorVersion.id })
    .from(indicatorVersion)
    .where(
      and(eq(indicatorVersion.indicatorId, indicatorId), eq(indicatorVersion.status, 'published')),
    )
    .orderBy(sql`${indicatorVersion.publishedAt} desc nulls last`, desc(indicatorVersion.id))
    .limit(1);
  if (!row) throw new Error(`indicator ${indicatorId} has no published version`);
  return row.id;
}

describe('createDraftFromPublished', () => {
  seededRepositoryTest(
    'waits for a live refresh before reading the publication to copy',
    async ({ db }) => {
      const { indicatorId, currentId } = await indicatorWithTwoPublications(
        db,
        'Concurrent publication refresh',
      );
      const [before, after] = await db.select({ id: schema.topic.id }).from(schema.topic).limit(2);
      if (!before || !after) throw new Error('The seed holds too few topics');
      const [original, replacement] = await db
        .insert(schema.uploadBatch)
        .values([
          {
            indicatorId,
            indicatorVersionId: currentId,
            originalFilename: 'original.csv',
            uploadedBy: ACTOR,
          },
          {
            indicatorId,
            indicatorVersionId: currentId,
            originalFilename: 'replacement.csv',
            uploadedBy: ACTOR,
          },
        ])
        .returning({ id: schema.uploadBatch.id });
      if (!original || !replacement) throw new Error('Missing refresh batches');
      await db
        .update(indicatorVersion)
        .set({ uploadBatchId: original.id })
        .where(eq(indicatorVersion.id, currentId));
      await db.insert(indicatorVersionTopic).values({
        indicatorVersionId: currentId,
        topicId: before.id,
      });
      let copying: ReturnType<typeof createDraftFromPublished> | undefined;
      try {
        await db.transaction(async (tx) => {
          await tx.execute(sql`LOCK TABLE indicator_version IN SHARE ROW EXCLUSIVE MODE`);
          copying = createDraftFromPublished(db, indicatorId, AS_ACTOR);
          await vi.waitFor(async () => {
            const rows = (await tx.execute(sql`
              SELECT EXISTS (SELECT 1 FROM pg_locks
                WHERE relation = 'indicator_version'::regclass
                  AND mode = 'RowExclusiveLock' AND NOT granted) AS waiting
            `)) as unknown as { waiting: boolean }[];
            expect(rows[0]?.waiting).toBe(true);
          });
          await tx
            .update(indicatorVersion)
            .set({ name: 'Refreshed publication', uploadBatchId: replacement.id })
            .where(eq(indicatorVersion.id, currentId));
          await tx
            .delete(indicatorVersionTopic)
            .where(eq(indicatorVersionTopic.indicatorVersionId, currentId));
          await tx.insert(indicatorVersionTopic).values({
            indicatorVersionId: currentId,
            topicId: after.id,
          });
          await tx.delete(schema.uploadBatch).where(eq(schema.uploadBatch.id, original.id));
        });
        const result = await copying;
        if (!result?.ok) throw new Error('Expected the concurrent draft copy to succeed');
        const [draft] = await db
          .select({ name: indicatorVersion.name, uploadBatchId: indicatorVersion.uploadBatchId })
          .from(indicatorVersion)
          .where(eq(indicatorVersion.id, result.versionId));
        expect(draft).toEqual({ name: 'Refreshed publication', uploadBatchId: replacement.id });
        expect(await storedTopicIdsOf(db, result.versionId)).toEqual([after.id]);
        expect(await storedTopicIdsOf(db, currentId)).toEqual([after.id]);
      } finally {
        await copying;
      }
    },
  );
  seededRepositoryTest(
    'copies the published version columns and lists into a new draft',
    async ({ db, seededIds }) => {
      const target = seededIds[0];
      if (target === undefined) throw new Error('The seed holds no indicators');
      const publishedId = await publishedVersionId(db, target);
      await db
        .update(indicatorVersion)
        .set({
          updateFrequency: 'every-n-years',
          updateFrequencyYears: 3,
          publishedFrom: '2021-09-01',
        })
        .where(eq(indicatorVersion.id, publishedId));
      const publishedTopics = await storedTopicIdsOf(db, publishedId);
      expect(publishedTopics.length).toBeGreaterThan(0);

      const result = await createDraftFromPublished(db, target, AS_ACTOR);

      expect(result).toMatchObject({ ok: true });
      if (!result.ok) throw new Error('expected a draft');

      const [published] = await db
        .select()
        .from(indicatorVersion)
        .where(eq(indicatorVersion.id, publishedId));
      const [draft] = await db
        .select()
        .from(indicatorVersion)
        .where(eq(indicatorVersion.id, result.versionId));

      expect(draft).toMatchObject({
        indicatorId: target,
        status: 'draft',
        publishedAt: null,
        name: published?.name,
        slug: published?.slug,
        definition: published?.definition,
        updateFrequency: 'every-n-years',
        updateFrequencyYears: 3,
        publishedFrom: '2021-09-01',
        valueTypeId: published?.valueTypeId,
        createdBy: ACTOR,
      });
      expect(await storedTopicIdsOf(db, result.versionId)).toEqual(publishedTopics);
      const placements = async (versionId: string) =>
        db
          .select({
            topicId: schema.indicatorVersionSubtopic.topicId,
            subtopicId: schema.indicatorVersionSubtopic.subtopicId,
          })
          .from(schema.indicatorVersionSubtopic)
          .where(eq(schema.indicatorVersionSubtopic.indicatorVersionId, versionId))
          .orderBy(schema.indicatorVersionSubtopic.subtopicId);
      expect(await placements(result.versionId)).toEqual(await placements(publishedId));
      await updateIndicatorDraft(
        db,
        target,
        'tagging',
        {},
        { topicIds: publishedTopics },
        AS_ACTOR,
      );
      expect(await placements(result.versionId)).toEqual(await placements(publishedId));
    },
  );

  seededRepositoryTest(
    "points the new draft at the published version's data, as confirmed",
    async ({ db, seededIds }) => {
      // The first test drafts the newest one.
      const target = seededIds[1];
      if (target === undefined) throw new Error('The seed holds no indicators');
      const [published] = await db
        .select({
          uploadBatchId: indicatorVersion.uploadBatchId,
          dataTableConfirmedAt: indicatorVersion.dataTableConfirmedAt,
        })
        .from(indicatorVersion)
        .where(eq(indicatorVersion.id, await publishedVersionId(db, target)));
      expect(published?.uploadBatchId).toEqual(expect.any(String));
      expect(published?.dataTableConfirmedAt).toEqual(expect.any(Date));

      const result = await createDraftFromPublished(db, target, AS_ACTOR);

      if (!result.ok) throw new Error('expected a draft');
      const [draft] = await db
        .select({
          uploadBatchId: indicatorVersion.uploadBatchId,
          dataTableConfirmedAt: indicatorVersion.dataTableConfirmedAt,
        })
        .from(indicatorVersion)
        .where(eq(indicatorVersion.id, result.versionId));
      expect(draft).toEqual(published);
    },
  );

  seededRepositoryTest('copies the tags of every dimension and their answers', async ({ db }) => {
    const { indicatorId, currentId } = await indicatorWithTwoPublications(
      db,
      'Tagged when published',
    );
    const lifeStage = await classificationIn(db, 'life_stage');
    const framework = await classificationIn(db, 'framework');
    await db
      .update(indicatorVersion)
      .set({ hasLifeStage: true, hasFramework: true })
      .where(eq(indicatorVersion.id, currentId));
    await db.insert(indicatorVersionClassification).values([
      { classificationId: lifeStage.id, indicatorVersionId: currentId },
      { classificationId: framework.id, indicatorVersionId: currentId },
    ]);

    const result = await createDraftFromPublished(db, indicatorId, AS_ACTOR);

    if (!result.ok) throw new Error('expected a draft');
    expect(await storedClassificationIdsOf(db, result.versionId)).toEqual(
      [lifeStage.id, framework.id].sort(),
    );
    const state = await getIndicatorDraftState(db, indicatorId);
    expect(state?.draft).toMatchObject({ hasLifeStage: true, hasFramework: true });
  });

  seededRepositoryTest.for<[string, (db: Database) => Promise<IndicatorDraftAttributes>]>([
    ['who calculated it', async () => ({ calculatedBy: 'other', calculatedByDetail: 'ONS' })],
    ['whether it has data quality issues', async () => ({ hasDataQualityIssues: true })],
    [
      'its confidence interval answers',
      async (db) => ({
        ciMethodId: await ciMethodId(db, 'Other method'),
        hasCiMethodModifications: null,
        ciMethodModificationsDetail: null,
        ciMethodDetail: 'Bootstrap intervals',
      }),
    ],
  ])('copies %s from the published version', async ([copied, columnsOf], { db }) => {
    const { indicatorId, currentId } = await indicatorWithTwoPublications(db, `Copies ${copied}`);
    const columns = await columnsOf(db);
    await db.update(indicatorVersion).set(columns).where(eq(indicatorVersion.id, currentId));

    await createDraftFromPublished(db, indicatorId, AS_ACTOR);

    const state = await getIndicatorDraftState(db, indicatorId);
    expect(state?.draft).toMatchObject(columns);
  });

  seededRepositoryTest(
    'copies the most recently published version, not the superseded one',
    async ({ db }) => {
      const { indicatorId, currentId, currentName, supersededId } =
        await indicatorWithTwoPublications(db, 'Superseded once');
      const [current, superseded] = await db
        .select({ id: schema.topic.id })
        .from(schema.topic)
        .limit(2);
      if (!current || !superseded) throw new Error('The seed holds too few topics');
      await db.insert(indicatorVersionTopic).values([
        { topicId: current.id, indicatorVersionId: currentId },
        { topicId: superseded.id, indicatorVersionId: supersededId },
      ]);

      const result = await createDraftFromPublished(db, indicatorId, AS_ACTOR);

      expect(result).toMatchObject({ ok: true });
      if (!result.ok) throw new Error('expected a draft');
      const [draft] = await db
        .select()
        .from(indicatorVersion)
        .where(eq(indicatorVersion.id, result.versionId));
      expect(draft?.name).toBe(currentName);
      expect(await storedTopicIdsOf(db, result.versionId)).toEqual([current.id]);
    },
  );

  seededRepositoryTest(
    'leaves the new draft unscheduled, whenever the published version was scheduled for',
    async ({ db }) => {
      const { indicatorId, currentId } = await indicatorWithTwoPublications(
        db,
        'Scheduled when published',
      );
      await db
        .update(indicatorVersion)
        .set({ scheduledPublishAt: new Date('2029-12-01T09:30:00.000Z') })
        .where(eq(indicatorVersion.id, currentId));

      const result = await createDraftFromPublished(db, indicatorId, AS_ACTOR);

      if (!result.ok) throw new Error('expected a draft');
      const state = await getIndicatorDraftState(db, indicatorId);
      expect(state?.draft?.scheduledPublishAt).toBeNull();
    },
  );

  seededRepositoryTest(
    'leaves the new draft not fast-tracked, whatever the published version gave as its reason',
    async ({ db }) => {
      const { indicatorId, currentId } = await indicatorWithTwoPublications(
        db,
        'Fast-tracked when published',
      );
      await db
        .update(indicatorVersion)
        .set({ fastTrackReason: 'For a ministerial briefing.' })
        .where(eq(indicatorVersion.id, currentId));

      const result = await createDraftFromPublished(db, indicatorId, AS_ACTOR);

      if (!result.ok) throw new Error('expected a draft');
      const state = await getIndicatorDraftState(db, indicatorId);
      expect(state?.draft?.fastTrackReason).toBeNull();
    },
  );

  seededRepositoryTest(
    'starts the new draft without the update summaries of the published version',
    async ({ db }) => {
      const { indicatorId, currentId } = await indicatorWithTwoPublications(
        db,
        'Summarised when published',
      );
      await db
        .update(indicatorVersion)
        .set({
          updateSummary: 'Added the 2024 data.',
          updateSummaryForReviewers: 'No other changes.',
        })
        .where(eq(indicatorVersion.id, currentId));

      const result = await createDraftFromPublished(db, indicatorId, AS_ACTOR);

      if (!result.ok) throw new Error('expected a draft');
      const state = await getIndicatorDraftState(db, indicatorId);
      expect(state?.draft).toMatchObject({ updateSummary: null, updateSummaryForReviewers: null });
    },
  );

  seededRepositoryTest('starts the new draft with its own QA check still to do', async ({ db }) => {
    const { indicatorId, currentId } = await indicatorWithTwoPublications(db, 'QA checked');
    await db
      .update(indicatorVersion)
      .set({ qaConfirmed: true })
      .where(eq(indicatorVersion.id, currentId));

    const result = await createDraftFromPublished(db, indicatorId, AS_ACTOR);

    if (!result.ok) throw new Error('expected a draft');
    const state = await getIndicatorDraftState(db, indicatorId);
    expect(state?.draft?.qaConfirmed).toBe(false);
  });

  seededRepositoryTest(
    'copies the demographics and age ranges of the published version, leaving them on it too',
    async ({ db }) => {
      const { indicatorId, currentId, supersededId } = await indicatorWithTwoPublications(
        db,
        'Ages when published',
      );
      await db
        .update(indicatorVersion)
        .set({
          demographics: ['sex', 'gender', 'ethnicity'],
          sexes: ['persons'],
          genders: ['non-binary'],
          ethnicGroups: ['mixed'],
          ageType: 'range',
        })
        .where(eq(indicatorVersion.id, currentId));
      await db.insert(indicatorVersionAgeRange).values([
        { indicatorVersionId: currentId, position: 0, ...sixteenPlus },
        { indicatorVersionId: currentId, position: 1, ...underFive },
        { indicatorVersionId: supersededId, position: 0, ...underFive },
      ]);

      const result = await createDraftFromPublished(db, indicatorId, AS_ACTOR);

      if (!result.ok) throw new Error('expected a draft');
      const state = await getIndicatorDraftState(db, indicatorId);
      expect(state?.draft).toMatchObject({
        demographics: ['sex', 'gender', 'ethnicity'],
        sexes: ['persons'],
        genders: ['non-binary'],
        ethnicGroups: ['mixed'],
        ageType: 'range',
        ageRanges: [sixteenPlus, underFive],
      });
      expect(await storedAgeRangesOf(db, currentId)).toEqual([sixteenPlus, underFive]);
    },
  );

  seededRepositoryTest(
    'copies the policy goals of the published version, in their order',
    async ({ db }) => {
      const { indicatorId, currentId, supersededId } = await indicatorWithTwoPublications(
        db,
        'Goals when published',
      );
      const first = {
        lowerComparison: 'less-than',
        lowerValue: 10,
        upperComparison: 'more-than-or-equal',
        upperValue: 20,
        polarity: 'higher-is-better',
        policyDetail: 'The national ambition.',
      } as const;
      const second = {
        lowerComparison: 'less-than-or-equal',
        lowerValue: 5,
        upperComparison: null,
        upperValue: null,
        polarity: 'lower-is-better',
        policyDetail: null,
      } as const;
      await db
        .update(indicatorVersion)
        .set({ hasGoalBenchmark: true })
        .where(eq(indicatorVersion.id, currentId));
      await db.insert(indicatorVersionGoal).values([
        { indicatorVersionId: currentId, position: 0, ...first },
        { indicatorVersionId: currentId, position: 1, ...second },
        { indicatorVersionId: supersededId, position: 0, ...second },
      ]);

      const result = await createDraftFromPublished(db, indicatorId, AS_ACTOR);

      if (!result.ok) throw new Error('expected a draft');
      const state = await getIndicatorDraftState(db, indicatorId);
      expect(state?.draft).toMatchObject({ hasGoalBenchmark: true, goals: [first, second] });
    },
  );

  seededRepositoryTest(
    "copies the published version's research links as earlier links and leaves the question unanswered",
    async ({ db }) => {
      const { indicatorId, currentId, supersededId } = await indicatorWithTwoPublications(
        db,
        'Research links when published',
      );
      const july = { url: 'https://www.gov.uk/july', linkText: 'July release' };
      const latest = { url: 'https://www.gov.uk/latest', linkText: 'Latest release' };
      await db
        .update(indicatorVersion)
        .set({ hasResearchLink: true })
        .where(eq(indicatorVersion.id, currentId));
      await db.insert(indicatorVersionResearchLink).values([
        { indicatorVersionId: currentId, position: 0, ...latest, addedInVersionId: currentId },
        { indicatorVersionId: currentId, position: 1, ...july, addedInVersionId: supersededId },
      ]);

      const result = await createDraftFromPublished(db, indicatorId, AS_ACTOR);

      if (!result.ok) throw new Error('expected a draft');
      const state = await getIndicatorDraftState(db, indicatorId);
      expect(state?.draft).toMatchObject({
        hasResearchLink: null,
        researchLinks: [
          {
            ...latest,
            addedInVersionId: currentId,
            publishedAt: new Date('2030-01-01T00:00:00Z'),
          },
          {
            ...july,
            addedInVersionId: supersededId,
            publishedAt: new Date('2029-01-01T00:00:00Z'),
          },
        ],
      });
    },
  );

  seededRepositoryTest(
    'copies the numerator and denominator sources of the published version',
    async ({ db }) => {
      const { indicatorId, currentId } = await indicatorWithTwoPublications(
        db,
        'Sources when published',
      );
      const { liveBirths, onsAlone } = await onsSources(db);
      await db.insert(indicatorVersionSource).values([
        { indicatorVersionId: currentId, part: 'numerator', position: 0, ...liveBirths },
        { indicatorVersionId: currentId, part: 'numerator', position: 1, ...onsAlone },
        { indicatorVersionId: currentId, part: 'denominator', position: 0, ...onsAlone },
      ]);

      const result = await createDraftFromPublished(db, indicatorId, AS_ACTOR);

      if (!result.ok) throw new Error('expected a draft');
      const state = await getIndicatorDraftState(db, indicatorId);
      expect(state?.draft).toMatchObject({
        numeratorSources: [liveBirths, onsAlone],
        denominatorSources: [onsAlone],
      });
    },
  );

  seededRepositoryTest('refuses a second draft for the same indicator', async ({ db }) => {
    const { indicatorId } = await indicatorWithTwoPublications(db, 'Drafted twice');
    await createDraftFromPublished(db, indicatorId, AS_ACTOR);

    await expect(createDraftFromPublished(db, indicatorId, AS_ACTOR)).resolves.toEqual({
      ok: false,
      reason: 'draft_exists',
    });
  });

  seededRepositoryTest(
    'opens the draft unlocked from a locked published version',
    async ({ db }) => {
      const { indicatorId } = await indicatorWithTwoPublications(db, 'Copied unlocked');

      const result = await createDraftFromPublished(db, indicatorId, AS_ACTOR);

      if (!result.ok) throw new Error('expected a draft');
      const state = await getIndicatorDraftState(db, indicatorId);
      expect(state?.draft?.isLocked).toBe(false);
    },
  );

  seededRepositoryTest('refuses a second draft while the first is locked', async ({ db }) => {
    const { indicatorId } = await indicatorWithTwoPublications(db, 'Drafted beside a lock');
    const first = await createDraftFromPublished(db, indicatorId, AS_ACTOR);
    if (!first.ok) throw new Error('expected a draft');
    await db
      .update(indicatorVersion)
      .set({ isLocked: true })
      .where(eq(indicatorVersion.id, first.versionId));

    await expect(createDraftFromPublished(db, indicatorId, AS_ACTOR)).resolves.toEqual({
      ok: false,
      reason: 'draft_exists',
    });
  });

  seededRepositoryTest('refuses a draft beside a scheduled version', async ({ db }) => {
    const { indicatorId } = await indicatorWithTwoPublications(db, 'Drafted beside a schedule');
    const first = await createDraftFromPublished(db, indicatorId, AS_ACTOR);
    if (!first.ok) throw new Error('expected a draft');
    await db
      .update(indicatorVersion)
      .set({ status: 'scheduled', isLocked: true })
      .where(eq(indicatorVersion.id, first.versionId));

    await expect(createDraftFromPublished(db, indicatorId, AS_ACTOR)).resolves.toEqual({
      ok: false,
      reason: 'draft_exists',
    });
  });

  seededRepositoryTest('refuses an indicator with nothing published', async ({ db }) => {
    const created = await newDraft(db, 'Never published');

    await expect(createDraftFromPublished(db, created.indicatorId, AS_ACTOR)).resolves.toEqual({
      ok: false,
      reason: 'not_published',
    });
  });
});

describe('getPublishedAnswers', () => {
  seededRepositoryTest(
    'reads the published version as a draft opened from it reads, so no task looks changed',
    async ({ db }) => {
      const { indicatorId, currentId } = await indicatorWithTwoPublications(
        db,
        'Every list when published',
      );
      const subtopics = await db
        .selectDistinctOn([schema.subtopic.topicId], {
          id: schema.subtopic.id,
          topicId: schema.subtopic.topicId,
        })
        .from(schema.subtopic)
        .limit(2);
      const [primary, secondary] = subtopics;
      if (!primary || !secondary) throw new Error('The seed holds too few subtopics');
      const lifeStage = await classificationIn(db, 'life_stage');
      const framework = await classificationIn(db, 'framework');
      const indicatorType = await classificationIn(db, 'indicator_type');
      const { liveBirths, onsAlone } = await onsSources(db);

      await db
        .update(indicatorVersion)
        .set({ hasLifeStage: true, hasFramework: true, ageType: 'range' })
        .where(eq(indicatorVersion.id, currentId));
      await db.insert(indicatorVersionTopic).values([
        { indicatorVersionId: currentId, topicId: primary.topicId },
        { indicatorVersionId: currentId, topicId: secondary.topicId },
      ]);
      await db.insert(schema.indicatorVersionSubtopic).values([
        { indicatorVersionId: currentId, topicId: primary.topicId, subtopicId: primary.id },
        { indicatorVersionId: currentId, topicId: secondary.topicId, subtopicId: secondary.id },
      ]);
      await db.insert(indicatorVersionClassification).values(
        [indicatorType, lifeStage, framework].map(({ id }) => ({
          classificationId: id,
          indicatorVersionId: currentId,
        })),
      );
      await db.insert(indicatorVersionAgeRange).values([
        { indicatorVersionId: currentId, position: 0, ...sixteenPlus },
        { indicatorVersionId: currentId, position: 1, ...underFive },
      ]);
      await db.insert(indicatorVersionSource).values([
        { indicatorVersionId: currentId, part: 'numerator', position: 0, ...liveBirths },
        { indicatorVersionId: currentId, part: 'numerator', position: 1, ...onsAlone },
        { indicatorVersionId: currentId, part: 'denominator', position: 0, ...onsAlone },
      ]);

      expect(await createDraftFromPublished(db, indicatorId, AS_ACTOR)).toMatchObject({
        ok: true,
      });
      const [state, published] = await Promise.all([
        getIndicatorDraftState(db, indicatorId),
        getPublishedAnswers(db, indicatorId),
      ]);
      if (!state?.draft || published === undefined) throw new Error('expected both versions');
      const { draft, draftCiMethodKind, ...indicator } = state;

      expect(published).toMatchObject({
        numeratorSources: [liveBirths, onsAlone],
        ageRanges: [sixteenPlus, underFive],
        topicIds: expect.arrayContaining([primary.topicId, secondary.topicId]),
        subtopicIds: expect.arrayContaining([primary.id, secondary.id]),
      });
      expect(published.classifications).toHaveLength(3);
      expect(
        indicatorTaskList({
          indicator,
          draft: { ...draft, ciMethodKind: draftCiMethodKind },
          published,
          review: null,
        }).changedTasks,
      ).toEqual([]);
    },
  );

  seededRepositoryTest(
    'copies the data values of a published indicator without a numerator into its update draft, each with its sources in order, so no task looks changed',
    async ({ db }) => {
      const { indicatorId, currentId } = await indicatorWithTwoPublications(
        db,
        'Data values when published',
      );
      const { liveBirths, onsAlone } = await onsSources(db);
      const admissions = {
        definition: 'Admissions',
        disclosureControl: 'yes' as const,
        disclosureControlDetail: 'Counts under 5 suppressed',
      };
      const population = {
        definition: 'Population',
        disclosureControl: 'not-applicable' as const,
        disclosureControlDetail: null,
      };

      await db
        .update(indicatorVersion)
        .set({
          hasNumeratorDenominator: false,
          numeratorDefinition: null,
          denominatorDefinition: null,
        })
        .where(eq(indicatorVersion.id, currentId));
      await db
        .delete(indicatorVersionSource)
        .where(eq(indicatorVersionSource.indicatorVersionId, currentId));
      await db.insert(indicatorVersionDataValue).values([
        { indicatorVersionId: currentId, position: 0, ...admissions },
        { indicatorVersionId: currentId, position: 1, ...population },
      ]);
      // The data values' sources take positions that run on through them.
      await db.insert(indicatorVersionSource).values([
        {
          indicatorVersionId: currentId,
          part: 'data-value',
          position: 0,
          dataValuePosition: 0,
          ...liveBirths,
        },
        {
          indicatorVersionId: currentId,
          part: 'data-value',
          position: 1,
          dataValuePosition: 0,
          ...onsAlone,
        },
        {
          indicatorVersionId: currentId,
          part: 'data-value',
          position: 2,
          dataValuePosition: 1,
          ...onsAlone,
        },
      ]);

      expect(await createDraftFromPublished(db, indicatorId, AS_ACTOR)).toMatchObject({
        ok: true,
      });
      const [state, published] = await Promise.all([
        getIndicatorDraftState(db, indicatorId),
        getPublishedAnswers(db, indicatorId),
      ]);
      if (!state?.draft || published === undefined) throw new Error('expected both versions');
      const { draft, draftCiMethodKind, ...indicator } = state;

      expect(draft.hasNumeratorDenominator).toBe(false);
      expect(draft.dataValues).toEqual([
        { ...admissions, sources: [liveBirths, onsAlone] },
        { ...population, sources: [onsAlone] },
      ]);
      expect(
        indicatorTaskList({
          indicator,
          draft: { ...draft, ciMethodKind: draftCiMethodKind },
          published,
          review: null,
        }).changedTasks,
      ).toEqual([]);
    },
  );

  seededRepositoryTest('reads nothing for a new indicator', async ({ db }) => {
    const created = await newDraft(db, 'Nothing published to read');

    expect(await getPublishedAnswers(db, created.indicatorId)).toBeUndefined();
  });
});
