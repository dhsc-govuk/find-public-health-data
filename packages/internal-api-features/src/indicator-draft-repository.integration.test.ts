import { TEAM_IDS } from '@fphd/auth';
import { type Database, schema } from '@fphd/db';
import type { Actor } from '@fphd/db/audit-log';
import { auditEntriesFor } from '@fphd/db/testing';
import { SLUG_LOCK_NAMESPACE } from '@fphd/internal-workflow';
import { MAX_AGE } from '@fphd/utils/ages';
import { VALUE_TYPE_IDS } from '@fphd/utils/value-type-and-unit';
import { eq, sql } from 'drizzle-orm';
import { v7 as randomUuidV7 } from 'uuid';
import { describe, expect } from 'vitest';
import { editVersion } from './edit-version.ts';
import {
  createIndicatorDraft,
  getIndicatorDraftState,
  getIndicatorNotesForReviewers,
  type IndicatorDraft,
  type IndicatorDraftAttributes,
  updateIndicatorDraft,
} from './indicator-draft-repository.ts';
import { getIndicatorById } from './indicator-list-repository.ts';
import { createDraftFromPublished } from './indicator-publish-repository.ts';
import {
  ACTOR,
  AS_ACTOR,
  AS_OTHER_ACTOR,
  ciMethodId,
  indicatorWithTwoPublications,
  lockWaited,
  lockWaiters,
  newDraft,
  OTHER_ACTOR,
  repositoryTest,
  sixteenPlus,
  storedTopicIdsOf,
  typeClassification,
  underFive,
} from './indicator-repository.testing.ts';
import { periodTypeColumns } from './indicator-section-columns.ts';
import { changesTask } from './indicator-task-audit-fields.ts';
import { completeDraft } from './indicator-workflow.testing.ts';
import { submitIndicator } from './indicator-workflow-repository.ts';
import { periodTypeAnswers } from './period-type.testing.ts';

const { indicator, indicatorVersion } = schema;

async function slugOf(db: Database, versionId: string): Promise<string | undefined> {
  const [row] = await db
    .select({ slug: indicatorVersion.slug })
    .from(indicatorVersion)
    .where(eq(indicatorVersion.id, versionId));
  return row?.slug;
}

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

/** Sessions in this test's database waiting on a slug lock. */
async function slugLockWaiters(db: Database): Promise<number> {
  const [row] = (await db.execute(sql`
    SELECT count(*)::int AS waiting FROM pg_locks
    WHERE locktype = 'advisory' AND NOT granted AND classid = ${SLUG_LOCK_NAMESPACE}::oid
      AND database = (SELECT oid FROM pg_database WHERE datname = current_database())
  `)) as unknown as { waiting: number }[];
  return row?.waiting ?? 0;
}

/**
 * Starts `write` while another transaction holds the slug's lock, having done `hold` first,
 * and answers what the write returns once that transaction commits. The write must be seen
 * waiting on the lock, so a write that skips it fails here rather than racing.
 */
async function writeWhileSlugHeld<Result>(
  db: Database,
  slug: string,
  write: () => Promise<Result>,
  hold: (tx: Transaction) => Promise<unknown> = async () => {},
): Promise<Result> {
  // Wrapped, or the transaction would await the write that is waiting for it to commit.
  const { pending } = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${SLUG_LOCK_NAMESPACE}, hashtext(${slug}))`);
    await hold(tx);
    const pending = write();
    await expect.poll(() => slugLockWaiters(db)).toBe(1);
    return { pending };
  });

  return pending;
}

describe('createIndicatorDraft', () => {
  repositoryTest('mints an identity with a short id and one draft version', async ({ db }) => {
    const created = await newDraft(db, 'A brand new indicator');

    const [identity] = await db
      .select()
      .from(indicator)
      .where(eq(indicator.id, created.indicatorId));
    const versions = await db
      .select()
      .from(indicatorVersion)
      .where(eq(indicatorVersion.indicatorId, created.indicatorId));

    expect(identity?.shortId).toBe(created.shortId);
    expect(identity?.teamId).toBe(TEAM_IDS.teamA);
    expect(versions).toHaveLength(1);
    expect(versions[0]).toMatchObject({
      id: created.versionId,
      status: 'draft',
      name: 'A brand new indicator',
      slug: 'a-brand-new-indicator',
      createdBy: ACTOR,
      updatedBy: ACTOR,
    });
  });

  repositoryTest('puts the indicator in the team it is given', async ({ db }) => {
    const created = await createIndicatorDraft(
      db,
      randomUuidV7(),
      { name: 'A Team B indicator' },
      AS_ACTOR,
      TEAM_IDS.teamB,
    );
    if (!created.ok) throw new Error('createIndicatorDraft refused the name');

    const [identity] = await db
      .select({ teamId: indicator.teamId })
      .from(indicator)
      .where(eq(indicator.id, created.indicatorId));

    expect(identity?.teamId).toBe(TEAM_IDS.teamB);
  });

  repositoryTest('refuses a name whose slug another indicator already holds', async ({ db }) => {
    await newDraft(db, 'A contested name');

    await expect(
      createIndicatorDraft(
        db,
        randomUuidV7(),
        { name: 'A contested name' },
        AS_ACTOR,
        TEAM_IDS.teamA,
      ),
    ).resolves.toEqual({
      ok: false,
      reason: 'slug_taken',
    });
  });

  repositoryTest('waits for another writer of the slug, then creates', async ({ db }) => {
    const result = await writeWhileSlugHeld(db, 'a-held-name', () =>
      createIndicatorDraft(db, randomUuidV7(), { name: 'A held name' }, AS_ACTOR, TEAM_IDS.teamA),
    );

    expect(result).toMatchObject({ ok: true });
  });

  repositoryTest('refuses a name whose slug a writer it waited for has taken', async ({ db }) => {
    const result = await writeWhileSlugHeld(
      db,
      'a-name-created-twice',
      () =>
        createIndicatorDraft(
          db,
          randomUuidV7(),
          { name: 'A name created twice' },
          AS_ACTOR,
          TEAM_IDS.teamA,
        ),
      async (tx) => {
        const [identity] = await tx
          .insert(indicator)
          .values({ teamId: TEAM_IDS.teamA })
          .returning({ id: indicator.id });
        if (!identity) throw new Error('inserted no indicator');
        await tx.insert(indicatorVersion).values({
          indicatorId: identity.id,
          status: 'draft',
          name: 'A name created twice',
          slug: 'a-name-created-twice',
          createdBy: ACTOR,
          updatedBy: ACTOR,
        });
      },
    );

    expect(result).toEqual({ ok: false, reason: 'slug_taken' });
  });

  repositoryTest('takes the id it is given', async ({ db }) => {
    const id = randomUuidV7();

    await expect(
      createIndicatorDraft(db, id, { name: 'A given id' }, AS_ACTOR, TEAM_IDS.teamA),
    ).resolves.toMatchObject({ ok: true, indicatorId: id });
  });

  repositoryTest(
    'answers a repeat with the indicator it created, writing nothing',
    async ({ db }) => {
      const id = randomUuidV7();
      const create = () =>
        createIndicatorDraft(db, id, { name: 'Created twice' }, AS_ACTOR, TEAM_IDS.teamA);
      const first = await create();
      if (!first.ok) throw new Error(`expected the indicator, not ${first.reason}`);

      await expect(create()).resolves.toEqual({ ...first, repeated: true });
      expect(
        await db.select().from(indicatorVersion).where(eq(indicatorVersion.indicatorId, id)),
      ).toHaveLength(1);
      expect(await auditEntriesFor(db, id)).toHaveLength(1);
    },
  );

  repositoryTest.for<[string, Actor, string, boolean]>([
    ['another user', AS_OTHER_ACTOR, TEAM_IDS.teamA, false],
    ['another team', AS_ACTOR, TEAM_IDS.teamB, false],
    ['another name', AS_ACTOR, TEAM_IDS.teamA, true],
  ])(
    'refuses the id of an indicator held under %s',
    async ([label, actor, teamId, renamed], { db }) => {
      const id = randomUuidV7();
      const name = `Held under ${label}`;
      const created = await createIndicatorDraft(db, id, { name }, AS_ACTOR, TEAM_IDS.teamA);
      if (!created.ok) throw new Error(`expected the indicator, not ${created.reason}`);
      const sent = renamed ? `${name}, renamed` : name;

      await expect(createIndicatorDraft(db, id, { name: sent }, actor, teamId)).resolves.toEqual({
        ok: false,
        reason: 'id_taken',
      });
    },
  );

  repositoryTest(
    'finds the indicator a copy of the request it waited for created',
    async ({ db }) => {
      const id = randomUuidV7();
      const create = () =>
        createIndicatorDraft(db, id, { name: 'Created at once' }, AS_ACTOR, TEAM_IDS.teamA);

      const result = await writeWhileSlugHeld(db, 'created-at-once', create, async (tx) => {
        await tx.insert(indicator).values({ id, teamId: TEAM_IDS.teamA });
        await tx.insert(indicatorVersion).values({
          indicatorId: id,
          status: 'draft',
          name: 'Created at once',
          slug: 'created-at-once',
          createdBy: ACTOR,
          updatedBy: ACTOR,
        });
      });

      expect(result).toMatchObject({ ok: true, indicatorId: id, repeated: true });
    },
  );
});

describe('updateIndicatorDraft', () => {
  repositoryTest('rewrites the draft columns and replaces its lists', async ({ db }) => {
    const created = await newDraft(db, 'Before');
    const [topic] = await db.select({ id: schema.topic.id }).from(schema.topic).limit(1);
    const classified = await typeClassification(db);
    if (!topic || !classified) throw new Error('The core data holds no topics or classifications');

    const result = await updateIndicatorDraft(
      db,
      created.indicatorId,
      'name',
      { name: 'After', definition: 'A definition' },
      { topicIds: [topic.id], classificationIds: { indicator_type: [classified.id] } },
      AS_OTHER_ACTOR,
    );

    expect(result).toEqual({ ok: true });
    const [version] = await db
      .select()
      .from(indicatorVersion)
      .where(eq(indicatorVersion.id, created.versionId));
    expect(version).toMatchObject({
      name: 'After',
      definition: 'A definition',
      createdBy: ACTOR,
      updatedBy: OTHER_ACTOR,
    });
    expect(await storedTopicIdsOf(db, created.versionId)).toEqual([topic.id]);

    await updateIndicatorDraft(db, created.indicatorId, 'tagging', {}, { topicIds: [] }, AS_ACTOR);

    expect(await storedTopicIdsOf(db, created.versionId)).toEqual([]);
  });

  repositoryTest('re-slugs a renamed draft', async ({ db }) => {
    const created = await newDraft(db, 'An early name');

    await updateIndicatorDraft(
      db,
      created.indicatorId,
      'name',
      { name: 'A later name' },
      {},
      AS_ACTOR,
    );

    expect(await slugOf(db, created.versionId)).toBe('a-later-name');
  });

  repositoryTest(
    'keeps the published slug on every version when the draft is renamed',
    async ({ db }) => {
      const { indicatorId, currentId, currentSlug } = await indicatorWithTwoPublications(
        db,
        'Renamed after publication',
      );
      const opened = await createDraftFromPublished(db, indicatorId, AS_ACTOR);
      if (!opened.ok) throw new Error('expected a draft');

      await updateIndicatorDraft(
        db,
        indicatorId,
        'name',
        { name: 'Renamed in the draft' },
        {},
        AS_ACTOR,
      );

      expect(await slugOf(db, currentId)).toBe(currentSlug);
      expect(await slugOf(db, opened.versionId)).toBe(currentSlug);
      expect(await getIndicatorById(db, indicatorId)).toMatchObject({
        name: 'Renamed in the draft',
        publishedSlug: currentSlug,
      });
    },
  );

  repositoryTest(
    "refuses to rename a live indicator's draft to a name whose slug another indicator carries",
    async ({ db }) => {
      await newDraft(db, 'A name another holds');
      const { indicatorId } = await indicatorWithTwoPublications(db, 'Live before the rename');
      const opened = await createDraftFromPublished(db, indicatorId, AS_ACTOR);
      if (!opened.ok) throw new Error('expected a draft');

      await expect(
        updateIndicatorDraft(
          db,
          indicatorId,
          'name',
          { name: 'A name another holds' },
          {},
          AS_ACTOR,
        ),
      ).resolves.toEqual({ ok: false, reason: 'slug_taken' });
      expect(await getIndicatorById(db, indicatorId)).toMatchObject({
        name: 'Live before the rename',
      });
    },
  );

  repositoryTest(
    "answers locked or no_draft, not slug_taken, for a live indicator's draft it cannot edit",
    async ({ db }) => {
      await newDraft(db, 'A name held elsewhere');
      const withoutDraft = await indicatorWithTwoPublications(db, 'Live with no draft');
      const withLockedDraft = await indicatorWithTwoPublications(db, 'Live with a locked draft');
      const opened = await createDraftFromPublished(db, withLockedDraft.indicatorId, AS_ACTOR);
      if (!opened.ok) throw new Error('expected a draft');
      await db
        .update(indicatorVersion)
        .set({ isLocked: true })
        .where(eq(indicatorVersion.id, opened.versionId));

      const rename = (indicatorId: string) =>
        updateIndicatorDraft(
          db,
          indicatorId,
          'name',
          { name: 'A name held elsewhere' },
          {},
          AS_ACTOR,
        );

      await expect(rename(withoutDraft.indicatorId)).resolves.toEqual({
        ok: false,
        reason: 'no_draft',
      });
      await expect(rename(withLockedDraft.indicatorId)).resolves.toEqual({
        ok: false,
        reason: 'locked',
      });
    },
  );

  repositoryTest(
    "renames a live indicator's draft back to a name one of its own versions carries",
    async ({ db }) => {
      const { indicatorId, currentSlug } = await indicatorWithTwoPublications(
        db,
        'Renamed and back',
      );
      await createDraftFromPublished(db, indicatorId, AS_ACTOR);
      await updateIndicatorDraft(db, indicatorId, 'name', { name: 'Renamed away' }, {}, AS_ACTOR);

      await expect(
        updateIndicatorDraft(db, indicatorId, 'name', { name: 'Renamed and back' }, {}, AS_ACTOR),
      ).resolves.toEqual({ ok: true });
      expect(await getIndicatorById(db, indicatorId)).toMatchObject({
        name: 'Renamed and back',
        publishedSlug: currentSlug,
      });
    },
  );

  repositoryTest(
    'refuses an unusable name even though a published indicator keeps its slug',
    async ({ db }) => {
      const { indicatorId } = await indicatorWithTwoPublications(db, 'Renamed unusably');
      await createDraftFromPublished(db, indicatorId, AS_ACTOR);

      await expect(
        updateIndicatorDraft(db, indicatorId, 'name', { name: '2024' }, {}, AS_ACTOR),
      ).rejects.toThrow('no usable slug');
    },
  );

  repositoryTest("refuses a rename onto another indicator's slug", async ({ db }) => {
    await newDraft(db, 'An occupied name');
    const created = await newDraft(db, 'A free name');

    await expect(
      updateIndicatorDraft(
        db,
        created.indicatorId,
        'name',
        { name: 'An occupied name' },
        {},
        AS_ACTOR,
      ),
    ).resolves.toEqual({ ok: false, reason: 'slug_taken' });
  });

  repositoryTest(
    'refuses a rename onto a slug a writer it waited for has taken',
    async ({ db }) => {
      const first = await newDraft(db, 'First of two renames');
      const second = await newDraft(db, 'Second of two renames');

      const result = await writeWhileSlugHeld(
        db,
        'a-name-both-want',
        () =>
          updateIndicatorDraft(
            db,
            second.indicatorId,
            'name',
            { name: 'A name both want' },
            {},
            AS_ACTOR,
          ),
        (tx) =>
          tx
            .update(indicatorVersion)
            .set({ name: 'A name both want', slug: 'a-name-both-want' })
            .where(eq(indicatorVersion.id, first.versionId)),
      );

      expect(result).toEqual({ ok: false, reason: 'slug_taken' });
    },
  );

  // Two renames swapping slugs each wait on the other's exclusion check unless the slug a
  // rename leaves is held as well as the one it takes.
  repositoryTest('waits for another writer of the slug it leaves, then renames', async ({ db }) => {
    const created = await newDraft(db, 'A name being left');

    const result = await writeWhileSlugHeld(db, 'a-name-being-left', () =>
      updateIndicatorDraft(
        db,
        created.indicatorId,
        'name',
        { name: 'A name moved to' },
        {},
        AS_ACTOR,
      ),
    );

    expect(result).toEqual({ ok: true });
    expect(await slugOf(db, created.versionId)).toBe('a-name-moved-to');
  });

  repositoryTest('holds all ages', async ({ db }) => {
    const created = await newDraft(db, 'All ages');

    await updateIndicatorDraft(db, created.indicatorId, 'ages', { ageType: 'all' }, {}, AS_ACTOR);

    expect((await getIndicatorDraftState(db, created.indicatorId))?.draft?.ageType).toBe('all');
  });

  repositoryTest('holds the list of each demographic collected', async ({ db }) => {
    const created = await newDraft(db, 'Demographics');
    const answers = {
      demographics: ['sex', 'ethnicity'],
      sexes: ['females'],
      genders: null,
      ethnicGroups: ['asian', 'other'],
    } satisfies IndicatorDraftAttributes;

    await updateIndicatorDraft(
      db,
      created.indicatorId,
      'sex-gender-and-ethnicity',
      answers,
      {},
      AS_ACTOR,
    );

    expect((await getIndicatorDraftState(db, created.indicatorId))?.draft).toMatchObject(answers);
  });

  repositoryTest.for<[string, IndicatorDraftAttributes]>([
    ['nothing collected', { demographics: [] }],
    // As a caller the types do not bind could send.
    ['a demographic outside the vocabulary', { demographics: ['age' as never] }],
    ['no sexes beside sex collected', { demographics: ['sex'], sexes: [] }],
    ['sex collected without its sexes', { demographics: ['sex'] }],
    ['sexes without sex collected', { demographics: ['gender'], sexes: ['persons'] }],
    ['a sex outside the vocabulary', { demographics: ['sex'], sexes: ['everyone' as never] }],
    ['genders without gender collected', { genders: ['other'] }],
    ['gender collected without its genders', { demographics: ['gender'] }],
    [
      'a gender outside the vocabulary',
      { demographics: ['gender'], genders: ['females' as never] },
    ],
    ['ethnic groups without ethnicity collected', { ethnicGroups: ['white'] }],
    [
      'no ethnic groups beside ethnicity collected',
      { demographics: ['ethnicity'], ethnicGroups: [] },
    ],
    ['a specific age without its unit', { ageType: 'specific', specificAge: 5 }],
    [
      'a specific age beside another age type',
      { ageType: 'other', specificAge: 5, specificAgeUnit: 'years' },
    ],
    ['other ages beside another age type', { ageType: 'range', ageDetail: 'Year 6' }],
    // The contract requires the age or the detail each age type asks for.
    ['a specific age type without its age', { ageType: 'specific' }],
    ['other ages without their detail', { ageType: 'other' }],
    [
      'a specific age beside all ages',
      { ageType: 'all', specificAge: 5, specificAgeUnit: 'years' },
    ],
    [
      'a specific age above the highest',
      { ageType: 'specific', specificAge: MAX_AGE + 1, specificAgeUnit: 'years' },
    ],
  ])('refuses %s', async ([name, attributes], { db }) => {
    const created = await newDraft(db, `Refuses ${name}`);

    await expect(
      updateIndicatorDraft(
        db,
        created.indicatorId,
        'definition-and-rationale',
        attributes,
        {},
        AS_ACTOR,
      ),
    ).rejects.toThrow();
  });

  repositoryTest(
    "writes a section's answers to the draft alone, leaving its name and slug",
    async ({ db }) => {
      const { indicatorId, currentId, currentName, currentSlug } =
        await indicatorWithTwoPublications(db, 'Answered in a new draft');
      const opened = await createDraftFromPublished(db, indicatorId, AS_ACTOR);
      if (!opened.ok) throw new Error('expected a draft');
      const [published] = await db
        .select()
        .from(indicatorVersion)
        .where(eq(indicatorVersion.id, currentId));

      const result = await updateIndicatorDraft(
        db,
        indicatorId,
        'definition-and-rationale',
        { definition: 'A new definition', rationale: 'A new rationale' },
        {},
        AS_OTHER_ACTOR,
      );

      expect(result).toEqual({ ok: true });
      const state = await getIndicatorDraftState(db, indicatorId);
      expect(state?.draft).toMatchObject({
        name: currentName,
        slug: currentSlug,
        definition: 'A new definition',
        rationale: 'A new rationale',
        updatedBy: OTHER_ACTOR,
      });
      const [after] = await db
        .select()
        .from(indicatorVersion)
        .where(eq(indicatorVersion.id, currentId));
      expect(after).toEqual(published);
    },
  );

  repositoryTest(
    'writes who calculated the indicator, and clears the other organisations on request',
    async ({ db }) => {
      const created = await newDraft(db, 'Calculated by others');

      await updateIndicatorDraft(
        db,
        created.indicatorId,
        'calculation',
        {
          standardMethodUsed: false,
          methodology: 'A method',
          calculatedBy: 'other',
          calculatedByDetail: 'ONS',
        },
        {},
        AS_ACTOR,
      );
      const asOther = await getIndicatorDraftState(db, created.indicatorId);
      await updateIndicatorDraft(
        db,
        created.indicatorId,
        'calculation',
        { calculatedBy: 'dhsc', calculatedByDetail: null },
        {},
        AS_ACTOR,
      );
      const asDhsc = await getIndicatorDraftState(db, created.indicatorId);

      expect(asOther?.draft).toMatchObject({
        standardMethodUsed: false,
        methodology: 'A method',
        calculatedBy: 'other',
        calculatedByDetail: 'ONS',
      });
      expect(asDhsc?.draft).toMatchObject({
        methodology: 'A method',
        calculatedBy: 'dhsc',
        calculatedByDetail: null,
      });
    },
  );

  repositoryTest('writes the confidence interval answers to the draft', async ({ db }) => {
    const created = await newDraft(db, 'Confidence intervals answered');
    const methodId = await ciMethodId(db, "Byar's method");

    const result = await updateIndicatorDraft(
      db,
      created.indicatorId,
      'confidence-intervals',
      {
        ciMethodId: methodId,
        hasCiMethodModifications: true,
        ciMethodModificationsDetail: 'Adjusted for clustering',
        ciMethodDetail: null,
      },
      {},
      AS_ACTOR,
    );

    expect(result).toEqual({ ok: true });
    const state = await getIndicatorDraftState(db, created.indicatorId);
    expect(state?.draft).toMatchObject({
      ciMethodId: methodId,
      hasCiMethodModifications: true,
      ciMethodModificationsDetail: 'Adjusted for clustering',
      ciMethodDetail: null,
    });
  });

  repositoryTest.for<[string, IndicatorDraftAttributes]>([
    [
      'the quality, caveats and interpretation answers',
      {
        hasDataQualityIssues: true,
        hasCaveats: true,
        caveatsDetail: 'Survey data.',
        hasOtherNotes: false,
        otherNotesDetail: null,
      },
    ],
    [
      'the variance and quality notes',
      {
        variation: 'Varies with the age structure of each area.',
        qualityAssurance: 'Checked against the published ONS figures.',
        sourceDataIssuesDetail: 'Chasing the late returns from two areas.',
      },
    ],
    [
      'the justifications',
      {
        ciMethodJustification: 'The standard method for rates.',
        dataSourcesJustification: 'The only national source.',
        inequalitiesIncluded: 'Deprivation deciles.',
        hasExclusions: true,
        exclusionsDetail: 'Areas with fewer than 5 deaths.',
        hasAutomation: false,
        automationDetail: null,
        noAutomationReason: 'No tool reads this source.',
      },
    ],
    [
      'the other comments',
      {
        sponsorsAndStakeholders: 'The national screening committee.',
        hasReviewerComments: true,
        reviewerCommentsDetail: 'Replaces indicator 108.',
      },
    ],
  ])('writes %s to the draft', async ([answers, attributes], { db }) => {
    const created = await newDraft(db, `Answered with ${answers}`);

    const result = await updateIndicatorDraft(
      db,
      created.indicatorId,
      'definition-and-rationale',
      attributes,
      {},
      AS_ACTOR,
    );

    expect(result).toEqual({ ok: true });
    const state = await getIndicatorDraftState(db, created.indicatorId);
    expect(state?.draft).toMatchObject(attributes);
  });

  repositoryTest('refuses an indicator with no draft', async ({ db }) => {
    const created = await newDraft(db, 'Draftless');
    await db.delete(indicatorVersion).where(eq(indicatorVersion.indicatorId, created.indicatorId));

    await expect(
      updateIndicatorDraft(db, created.indicatorId, 'definition-and-rationale', {}, {}, AS_ACTOR),
    ).resolves.toEqual({
      ok: false,
      reason: 'no_draft',
    });
  });
});

describe('updateIndicatorDraft given the version a form was shown', () => {
  // Versions as a form that edits only the definition would compute them.
  const versionOf = (draft: IndicatorDraft) => editVersion({ definition: draft.definition });
  const shown = editVersion({ definition: null });

  async function definitionOf(db: Database, versionId: string) {
    const [row] = await db
      .select({ definition: indicatorVersion.definition })
      .from(indicatorVersion)
      .where(eq(indicatorVersion.id, versionId));
    return row?.definition;
  }

  repositoryTest('saves a draft whose version is the one shown', async ({ db }) => {
    const created = await newDraft(db, 'Saved as shown');

    const result = await updateIndicatorDraft(
      db,
      created.indicatorId,
      'definition-and-rationale',
      { definition: 'Saved' },
      {},
      AS_ACTOR,
      { version: shown, versionOf },
    );

    expect(result).toEqual({ ok: true });
    expect(await definitionOf(db, created.versionId)).toBe('Saved');
  });

  repositoryTest(
    'refuses a save of a draft changed since, writing nothing and answering its version now',
    async ({ db }) => {
      const created = await newDraft(db, 'Changed since shown');
      await updateIndicatorDraft(
        db,
        created.indicatorId,
        'definition-and-rationale',
        { definition: 'First' },
        {},
        AS_ACTOR,
        {
          version: shown,
          versionOf,
        },
      );

      const result = await updateIndicatorDraft(
        db,
        created.indicatorId,
        'definition-and-rationale',
        { definition: 'Second' },
        {},
        AS_OTHER_ACTOR,
        { version: shown, versionOf },
      );

      expect(result).toEqual({
        ok: false,
        reason: 'changed',
        version: editVersion({ definition: 'First' }),
      });
      expect(await definitionOf(db, created.versionId)).toBe('First');
      expect(await auditEntriesFor(db, created.indicatorId)).toHaveLength(2);
    },
  );

  repositoryTest(
    "answers changed, not slug_taken, for a stale form renaming a live indicator's draft onto a taken slug",
    async ({ db }) => {
      await newDraft(db, 'Taken by another');
      const { indicatorId } = await indicatorWithTwoPublications(db, 'Live and renamed twice');
      const opened = await createDraftFromPublished(db, indicatorId, AS_ACTOR);
      if (!opened.ok) throw new Error('expected a draft');
      const nameVersionOf = (draft: IndicatorDraft) => editVersion({ name: draft.name });
      const shownName = editVersion({ name: 'Live and renamed twice' });
      await updateIndicatorDraft(db, indicatorId, 'name', { name: 'Renamed first' }, {}, AS_ACTOR, {
        version: shownName,
        versionOf: nameVersionOf,
      });

      const result = await updateIndicatorDraft(
        db,
        indicatorId,
        'name',
        { name: 'Taken by another' },
        {},
        AS_OTHER_ACTOR,
        { version: shownName, versionOf: nameVersionOf },
      );

      expect(result).toEqual({
        ok: false,
        reason: 'changed',
        version: editVersion({ name: 'Renamed first' }),
      });
    },
  );

  repositoryTest('saves when only what the version does not cover has changed', async ({ db }) => {
    const created = await newDraft(db, 'Changed elsewhere');
    await updateIndicatorDraft(
      db,
      created.indicatorId,
      'definition-and-rationale',
      { rationale: 'Elsewhere' },
      {},
      AS_ACTOR,
    );

    const result = await updateIndicatorDraft(
      db,
      created.indicatorId,
      'definition-and-rationale',
      { definition: 'Saved' },
      {},
      AS_OTHER_ACTOR,
      { version: shown, versionOf },
    );

    expect(result).toEqual({ ok: true });
  });

  repositoryTest("takes the version from the draft's lists too", async ({ db }) => {
    const created = await newDraft(db, 'Lists changed since');
    const ageRangesVersion = (draft: IndicatorDraft) => editVersion(draft.ageRanges);
    await updateIndicatorDraft(
      db,
      created.indicatorId,
      'ages',
      {},
      { ageRanges: [sixteenPlus] },
      AS_ACTOR,
    );

    const result = await updateIndicatorDraft(
      db,
      created.indicatorId,
      'ages',
      {},
      { ageRanges: [] },
      AS_ACTOR,
      {
        version: editVersion([]),
        versionOf: ageRangesVersion,
      },
    );

    expect(result).toMatchObject({ ok: false, reason: 'changed' });
  });

  repositoryTest(
    'refuses a save that waited on another save of the version shown to both',
    async ({ db }) => {
      const created = await newDraft(db, 'Two saves at once');

      // Returned in an object so the transaction doesn't wait for the save, which is itself
      // waiting for the transaction to commit.
      const { waiting } = await db.transaction(async (tx) => {
        await tx
          .update(indicatorVersion)
          .set({ definition: 'First' })
          .where(eq(indicatorVersion.id, created.versionId));
        const waiting = updateIndicatorDraft(
          db,
          created.indicatorId,
          'definition-and-rationale',
          { definition: 'Second' },
          {},
          AS_OTHER_ACTOR,
          { version: shown, versionOf },
        );
        await lockWaited(db);
        return { waiting };
      });

      expect(await waiting).toMatchObject({ ok: false, reason: 'changed' });
      expect(await definitionOf(db, created.versionId)).toBe('First');
    },
  );
});

describe('the audit log of draft writes', () => {
  repositoryTest('records a new draft with its version id and team', async ({ db }) => {
    const created = await newDraft(db, 'Audited new draft');

    const [entry] = await auditEntriesFor(db, created.indicatorId);
    expect(entry).toMatchObject({
      actorId: ACTOR,
      action: 'indicator.draft_created',
      entityType: 'indicator',
      requestId: null,
    });
    expect(entry?.changes).toMatchObject({
      id: { before: null, after: created.versionId },
      indicatorId: { before: null, after: created.indicatorId },
      name: { before: null, after: 'Audited new draft' },
      slug: { before: null, after: 'audited-new-draft' },
      status: { before: null, after: 'draft' },
      teamId: { before: null, after: TEAM_IDS.teamA },
    });
  });

  repositoryTest('records only the columns a save changed', async ({ db }) => {
    const created = await newDraft(db, 'Audited rename');

    await updateIndicatorDraft(
      db,
      created.indicatorId,
      'name',
      { name: 'Audited renamed' },
      {},
      AS_OTHER_ACTOR,
    );

    const [, entry] = await auditEntriesFor(db, created.indicatorId);
    expect(entry).toEqual({
      actorId: OTHER_ACTOR,
      action: 'indicator.draft_updated',
      entityType: 'indicator',
      requestId: null,
      changes: {
        name: { before: 'Audited rename', after: 'Audited renamed' },
        slug: { before: 'audited-rename', after: 'audited-renamed' },
      },
    });
  });

  repositoryTest('records a replaced list whole, before and after', async ({ db }) => {
    const created = await newDraft(db, 'Audited age ranges');
    const first = [sixteenPlus];
    const second = [underFive, ...first];

    await updateIndicatorDraft(
      db,
      created.indicatorId,
      'ages',
      { ageType: 'range' },
      { ageRanges: first },
      AS_ACTOR,
    );
    await updateIndicatorDraft(
      db,
      created.indicatorId,
      'ages',
      {},
      { ageRanges: second },
      AS_ACTOR,
    );

    const [, withAgeRanges, replaced] = await auditEntriesFor(db, created.indicatorId);
    expect(withAgeRanges?.changes).toEqual({
      ageType: { before: null, after: 'range' },
      ageRanges: { before: [], after: first },
    });
    expect(replaced?.changes).toEqual({ ageRanges: { before: first, after: second } });
  });

  repositoryTest(
    'writes the research links in order, reading the one the draft adds as its own',
    async ({ db }) => {
      const created = await newDraft(db, 'Research links answered');
      const latest = { url: 'https://www.gov.uk/latest', linkText: 'Latest release' };

      await updateIndicatorDraft(
        db,
        created.indicatorId,
        'research-and-statistics-links',
        { hasResearchLink: true },
        { researchLinks: [{ ...latest, addedInVersionId: null }] },
        AS_ACTOR,
      );
      const answered = await getIndicatorDraftState(db, created.indicatorId);
      await updateIndicatorDraft(
        db,
        created.indicatorId,
        'research-and-statistics-links',
        { hasResearchLink: false },
        { researchLinks: [] },
        AS_ACTOR,
      );
      const cleared = await getIndicatorDraftState(db, created.indicatorId);

      expect(answered?.draft).toMatchObject({
        hasResearchLink: true,
        researchLinks: [{ ...latest, addedInVersionId: null, publishedAt: null }],
      });
      expect(cleared?.draft).toMatchObject({ hasResearchLink: false, researchLinks: [] });
      const [, withLink, withoutLink] = await auditEntriesFor(db, created.indicatorId);
      expect(withLink?.changes).toEqual({
        hasResearchLink: { before: null, after: true },
        researchLinks: { before: [], after: [{ ...latest, addedInVersionId: null }] },
      });
      expect(withoutLink?.changes).toEqual({
        hasResearchLink: { before: true, after: false },
        researchLinks: { before: [{ ...latest, addedInVersionId: null }], after: [] },
      });
    },
  );

  repositoryTest(
    'writes the policy goals in order, their values as they were given',
    async ({ db }) => {
      const created = await newDraft(db, 'Policy goals answered');
      const goals = [
        {
          lowerComparison: 'less-than',
          lowerValue: 0.956000001,
          upperComparison: 'more-than-or-equal',
          upperValue: 1.161000001,
          polarity: 'lower-is-better',
          policyDetail: 'Below the England value for 2013/14.',
        },
        {
          lowerComparison: 'less-than-or-equal',
          lowerValue: -2,
          upperComparison: null,
          upperValue: null,
          polarity: 'higher-is-better',
          policyDetail: null,
        },
      ] as const;

      await updateIndicatorDraft(
        db,
        created.indicatorId,
        'benchmarking',
        { hasGoalBenchmark: true },
        { goals: [...goals] },
        AS_ACTOR,
      );
      const answered = await getIndicatorDraftState(db, created.indicatorId);
      await updateIndicatorDraft(
        db,
        created.indicatorId,
        'benchmarking',
        { hasGoalBenchmark: false },
        { goals: [] },
        AS_ACTOR,
      );
      const cleared = await getIndicatorDraftState(db, created.indicatorId);

      expect(answered?.draft).toMatchObject({ hasGoalBenchmark: true, goals });
      expect(cleared?.draft).toMatchObject({ hasGoalBenchmark: false, goals: [] });
      const [, withGoals, withoutGoals] = await auditEntriesFor(db, created.indicatorId);
      expect(withGoals?.changes).toEqual({
        hasGoalBenchmark: { before: null, after: true },
        goals: { before: [], after: goals },
      });
      expect(withoutGoals?.changes).toEqual({
        hasGoalBenchmark: { before: true, after: false },
        goals: { before: goals, after: [] },
      });
    },
  );

  repositoryTest('records nothing for a save that changes nothing', async ({ db }) => {
    const created = await newDraft(db, 'Audited no-op');
    const topics = await db.select({ id: schema.topic.id }).from(schema.topic).limit(2);
    const topicIds = topics.map(({ id }) => id);

    await updateIndicatorDraft(db, created.indicatorId, 'tagging', {}, { topicIds }, AS_ACTOR);
    await updateIndicatorDraft(
      db,
      created.indicatorId,
      'name',
      { name: 'Audited no-op' },
      { topicIds: [...topicIds].reverse() },
      AS_ACTOR,
    );

    expect((await auditEntriesFor(db, created.indicatorId)).map(({ action }) => action)).toEqual([
      'indicator.draft_created',
      'indicator.draft_updated',
    ]);
  });

  repositoryTest(
    'records as removed only the list rows the save itself removed',
    async ({ db }) => {
      const created = await newDraft(db, 'Audited concurrent unlink');
      const topics = await db.select({ id: schema.topic.id }).from(schema.topic).limit(2);
      const [gone, kept] = topics.map(({ id }) => id);
      if (gone === undefined || kept === undefined)
        throw new Error('the core data has too few topics');
      await updateIndicatorDraft(
        db,
        created.indicatorId,
        'tagging',
        {},
        { topicIds: [gone, kept] },
        AS_ACTOR,
      );

      // Another writer removes a link, as a topic's deletion does, and holds it while the save runs.
      const { saving } = await db.transaction(async (tx) => {
        await tx
          .delete(schema.indicatorVersionTopic)
          .where(eq(schema.indicatorVersionTopic.topicId, gone));
        const saving = updateIndicatorDraft(
          db,
          created.indicatorId,
          'tagging',
          {},
          { topicIds: [kept] },
          AS_ACTOR,
        );
        await expect.poll(() => lockWaiters(db)).toBe(1);
        return { saving };
      });
      await saving;

      expect((await auditEntriesFor(db, created.indicatorId)).map(({ action }) => action)).toEqual([
        'indicator.draft_created',
        'indicator.draft_updated',
      ]);
    },
  );

  repositoryTest('records nothing for an indicator without a draft', async ({ db }) => {
    const unknown = '00000000-0000-7000-8000-0000000000fe';

    await updateIndicatorDraft(db, unknown, 'name', { name: 'Nobody' }, {}, AS_ACTOR);

    expect(await auditEntriesFor(db, unknown)).toEqual([]);
  });

  repositoryTest(
    'records a draft opened from the published version, lists and all',
    async ({ db }) => {
      const created = await newDraft(db, 'Audited reopened');
      const first = [sixteenPlus];
      await updateIndicatorDraft(
        db,
        created.indicatorId,
        'ages',
        { ageType: 'range' },
        { ageRanges: first },
        AS_ACTOR,
      );
      await db
        .update(indicatorVersion)
        .set({ status: 'published', publishedAt: new Date() })
        .where(eq(indicatorVersion.id, created.versionId));

      const opened = await createDraftFromPublished(db, created.indicatorId, AS_OTHER_ACTOR);
      if (!opened.ok) throw new Error('opened no draft');

      const entry = (await auditEntriesFor(db, created.indicatorId)).at(-1);
      expect(entry).toMatchObject({
        actorId: OTHER_ACTOR,
        action: 'indicator.draft_created_from_published',
      });
      expect(entry?.changes).toMatchObject({
        id: { before: null, after: opened.versionId },
        name: { before: null, after: 'Audited reopened' },
        ageType: { before: null, after: 'range' },
        ageRanges: { before: [], after: first },
      });
    },
  );
});

describe('getIndicatorNotesForReviewers', () => {
  repositoryTest("reads a new indicator's draft, with its team", async ({ db }) => {
    const created = await newDraft(db, 'Notes from a draft');
    await updateIndicatorDraft(
      db,
      created.indicatorId,
      'definition-and-rationale',
      { variation: 'Little.', hasReviewerComments: true, reviewerCommentsDetail: 'See 2020.' },
      {},
      AS_ACTOR,
    );

    const found = await getIndicatorNotesForReviewers(db, created.indicatorId);

    expect(found).toMatchObject({
      version: {
        id: created.versionId,
        variation: 'Little.',
        hasReviewerComments: true,
        reviewerCommentsDetail: 'See 2020.',
        qualityAssurance: null,
      },
    });
  });

  repositoryTest('reads a draft with nothing answered yet', async ({ db }) => {
    const created = await newDraft(db, 'Notes not written yet');

    const found = await getIndicatorNotesForReviewers(db, created.indicatorId);

    expect(found?.version).toMatchObject({ id: created.versionId, variation: null });
  });

  repositoryTest('reads the published version while there is no draft', async ({ db }) => {
    const published = await indicatorWithTwoPublications(db, 'Notes as published');
    await db
      .update(indicatorVersion)
      .set({ variation: 'As published.' })
      .where(eq(indicatorVersion.id, published.currentId));

    const found = await getIndicatorNotesForReviewers(db, published.indicatorId);

    expect(found?.version).toMatchObject({ id: published.currentId, variation: 'As published.' });
  });

  repositoryTest('prefers the draft to the version it revises', async ({ db }) => {
    const published = await indicatorWithTwoPublications(db, 'Notes being revised');
    await db
      .update(indicatorVersion)
      .set({ variation: 'As published.' })
      .where(eq(indicatorVersion.id, published.currentId));
    await createDraftFromPublished(db, published.indicatorId, AS_ACTOR);
    await updateIndicatorDraft(
      db,
      published.indicatorId,
      'definition-and-rationale',
      { variation: null },
      {},
      AS_ACTOR,
    );

    const found = await getIndicatorNotesForReviewers(db, published.indicatorId);

    expect(found?.version.id).not.toBe(published.currentId);
    expect(found?.version.variation).toBeNull();
  });

  repositoryTest('reads nothing for an id no indicator has', async ({ db }) => {
    expect(
      await getIndicatorNotesForReviewers(db, '00000000-0000-7000-8000-000000000000'),
    ).toBeUndefined();
  });
});

describe('getIndicatorDraftState', () => {
  repositoryTest(
    'reads the draft of an indicator that has never been published',
    async ({ db }) => {
      const created = await newDraft(db, 'A draft awaiting its first publication');

      const state = await getIndicatorDraftState(db, created.indicatorId);

      expect(state?.id).toBe(created.indicatorId);
      expect(state?.shortId).toBe(created.shortId);
      expect(state?.draft?.name).toBe('A draft awaiting its first publication');
      expect(state).toMatchObject({ indicatorStatus: 'new', draftStatus: 'draft' });
    },
  );

  repositoryTest('reports the published version behind a draft being revised', async ({ db }) => {
    const published = await indicatorWithTwoPublications(db, 'Being revised');
    await createDraftFromPublished(db, published.indicatorId, AS_ACTOR);

    const state = await getIndicatorDraftState(db, published.indicatorId);

    expect(state?.draft?.name).toBe(published.currentName);
    expect(state).toMatchObject({ indicatorStatus: 'live', draftStatus: 'draft' });
  });

  repositoryTest('reports no draft for a published indicator nobody is editing', async ({ db }) => {
    const published = await indicatorWithTwoPublications(db, 'Nobody editing');

    const state = await getIndicatorDraftState(db, published.indicatorId);

    expect(state?.draft).toBeNull();
    expect(state).toMatchObject({ indicatorStatus: 'live', draftStatus: null });
  });

  repositoryTest(
    "reports the kind of the draft's CI method, and none before one is chosen",
    async ({ db }) => {
      const created = await newDraft(db, 'A draft choosing its CI method');

      const before = await getIndicatorDraftState(db, created.indicatorId);
      await updateIndicatorDraft(
        db,
        created.indicatorId,
        'confidence-intervals',
        { ciMethodId: await ciMethodId(db, 'No confidence intervals available') },
        {},
        AS_ACTOR,
      );
      const after = await getIndicatorDraftState(db, created.indicatorId);

      expect(before?.draftCiMethodKind).toBeNull();
      expect(after?.draftCiMethodKind).toBe('none');
    },
  );

  repositoryTest(
    "reports the name of the draft's value type, and none before one is chosen",
    async ({ db }) => {
      const created = await newDraft(db, 'A draft choosing its value type');

      const before = await getIndicatorDraftState(db, created.indicatorId);
      await updateIndicatorDraft(
        db,
        created.indicatorId,
        'value-type-and-units',
        { valueTypeId: VALUE_TYPE_IDS.score },
        {},
        AS_ACTOR,
      );
      const after = await getIndicatorDraftState(db, created.indicatorId);

      expect(before?.draftValueTypeName).toBeNull();
      expect(after?.draftValueTypeName).toBe('Score');
    },
  );

  repositoryTest('reads the scheduled publication as it was written', async ({ db }) => {
    const created = await newDraft(db, 'A draft with a publishing date');

    const before = await getIndicatorDraftState(db, created.indicatorId);
    await updateIndicatorDraft(
      db,
      created.indicatorId,
      'publishing-date',
      { scheduledPublishAt: new Date('2027-09-14T08:30:00.000Z') },
      {},
      AS_ACTOR,
    );
    const after = await getIndicatorDraftState(db, created.indicatorId);

    expect(before?.draft?.scheduledPublishAt).toBeNull();
    expect(after?.draft?.scheduledPublishAt).toEqual(new Date('2027-09-14T08:30:00.000Z'));
  });

  repositoryTest(
    "reads the indicator's team and where the draft's latest submission stands",
    async ({ db }) => {
      const created = await newDraft(db, 'A draft submitted for approval');
      const before = await getIndicatorDraftState(db, created.indicatorId);
      const submitted = await submitIndicator(
        db,
        created.indicatorId,
        await completeDraft(db, created),
        AS_ACTOR,
      );
      const after = await getIndicatorDraftState(db, created.indicatorId);

      expect(submitted).toEqual({ ok: true });
      expect(before).toMatchObject({ teamId: TEAM_IDS.teamA, draftSubmissionStatus: null });
      expect(after).toMatchObject({ teamId: TEAM_IDS.teamA, draftSubmissionStatus: 'submitted' });
      expect(after?.draft?.isLocked).toBe(true);
    },
  );

  repositoryTest('finds nothing for an indicator that does not exist', async ({ db }) => {
    await expect(
      getIndicatorDraftState(db, '00000000-0000-7000-8000-000000000000'),
    ).resolves.toBeUndefined();
  });
});

repositoryTest(
  'persists and audits setting and clearing the publication start in the period type task',
  async ({ db }) => {
    const created = await newDraft(db, 'Editable publication start');
    for (const publishedFrom of ['2020-01-01', '']) {
      const attributes = periodTypeColumns.toAttributes(periodTypeAnswers({ publishedFrom }));
      expect(
        await updateIndicatorDraft(
          db,
          created.indicatorId,
          'period-type',
          attributes,
          {},
          AS_ACTOR,
        ),
      ).toMatchObject({ ok: true });
      const state = await getIndicatorDraftState(db, created.indicatorId);
      expect(state?.draft?.publishedFrom).toBe(publishedFrom || null);
      const entry = (await auditEntriesFor(db, created.indicatorId)).at(-1);
      expect(entry?.changes).toMatchObject({
        publishedFrom: {
          before: publishedFrom ? null : '2020-01-01',
          after: publishedFrom || null,
        },
      });
      expect(changesTask('period-type', Object.keys(entry?.changes ?? {}))).toBe(true);
    }
  },
);
