import { FAKE_USER_IDS, TEAM_IDS } from '@fphd/auth';
import { type Database, schema } from '@fphd/db';
import { eq, sql } from 'drizzle-orm';
import { describe, expect } from 'vitest';

import {
  draftStatusSchema,
  draftSubmissionStatusSchema,
  INDICATOR_SORT_COLUMNS,
  type IndicatorSort,
  indicatorStatusSchema,
  type PublishingState,
  publishingStatus,
  reviewResponseKindSchema,
  updateDecisionSchema,
} from './contract.ts';
import {
  listIndicatorsPage,
  listIndicatorsScheduled,
  listIndicatorsUnderReview,
  publishingStatusLabelSql,
} from './indicator-list-repository.ts';
import { createDraftFromPublished } from './indicator-publish-repository.ts';
import {
  AS_ACTOR,
  AS_OTHER_ACTOR,
  indicatorWithTwoPublications,
  newDraft,
  OTHER_ACTOR,
  seededRepositoryTest,
} from './indicator-repository.testing.ts';
import { completeDraft, scheduledDraft } from './indicator-workflow.testing.ts';
import { assignReviewers, submitIndicator } from './indicator-workflow-repository.ts';

const EVERY_INDICATOR = { all: true } as const;

const { indicator, indicatorVersion } = schema;

/** Sets what the draft's publishing date task holds, as the publisher's answers would. */
async function setPublishingDate(
  db: Database,
  versionId: string,
  scheduledPublishAt: Date | null,
  fastTrackReason: string | null = null,
) {
  await db
    .update(indicatorVersion)
    .set({ scheduledPublishAt, fastTrackReason })
    .where(eq(indicatorVersion.id, versionId));
}

/**
 * Three indicators that a search for `animal` finds and nothing else does:
 * - apple: new, in Team A, written by the actor, with a date in March 2031
 * - banana: new, in Team B, written by the other actor, fast-tracked to January 2031
 * - cherry: new, in Team A, with no date yet
 */
async function threeIndicators(db: Database, animal: string) {
  const apple = await newDraft(db, `${animal} apple`);
  await setPublishingDate(db, apple.versionId, new Date('2031-03-01T00:00:00Z'));

  const banana = await newDraft(db, `${animal} banana`);
  await setPublishingDate(db, banana.versionId, new Date('2031-01-01T00:00:00Z'), 'Urgent');
  await db
    .update(indicator)
    .set({ teamId: TEAM_IDS.teamB })
    .where(eq(indicator.id, banana.indicatorId));
  await db
    .update(indicatorVersion)
    .set({ createdBy: OTHER_ACTOR })
    .where(eq(indicatorVersion.id, banana.versionId));

  const cherry = await newDraft(db, `${animal} cherry`);

  return { apple: apple.indicatorId, banana: banana.indicatorId, cherry: cherry.indicatorId };
}

async function sortedIds(db: Database, animal: string, sort: IndicatorSort) {
  const page = await listIndicatorsPage(db, 1, 10, EVERY_INDICATOR, animal, sort);
  return page.indicators.map((row) => row.id);
}

describe('the publishing date on each row', () => {
  async function listed(db: Database, id: string) {
    const page = await listIndicatorsPage(db, 1, 1000, EVERY_INDICATOR);
    return page.indicators.find((row) => row.id === id);
  }

  seededRepositoryTest("reads the draft's date and whether it is fast-tracked", async ({ db }) => {
    const created = await newDraft(db, 'Fast-tracked numbat');
    await setPublishingDate(db, created.versionId, new Date('2031-02-03T00:00:00Z'), 'Urgent');

    expect(await listed(db, created.indicatorId)).toMatchObject({
      draftScheduledPublishAt: new Date('2031-02-03T00:00:00Z'),
      draftFastTracked: true,
      publishedAt: null,
    });
  });

  seededRepositoryTest(
    'reads no date and no fast-track for a new draft before a date is entered',
    async ({ db }) => {
      const created = await newDraft(db, 'Undated numbat');

      expect(await listed(db, created.indicatorId)).toMatchObject({
        draftScheduledPublishAt: null,
        draftFastTracked: false,
        publishedAt: null,
      });
    },
  );

  seededRepositoryTest(
    'reads when the version now live was published, beside an update with no date',
    async ({ db }) => {
      const { indicatorId } = await indicatorWithTwoPublications(db, 'Live numbat');
      const update = await createDraftFromPublished(db, indicatorId, AS_OTHER_ACTOR);
      if (!update.ok) throw new Error(`the update made no draft: ${update.reason}`);
      await setPublishingDate(db, update.versionId, null);

      expect(await listed(db, indicatorId)).toMatchObject({
        draftStatus: 'draft',
        draftScheduledPublishAt: null,
        draftFastTracked: false,
        publishedAt: new Date('2030-01-01T00:00:00Z'),
      });
    },
  );
});

describe('sorting the dashboard list', () => {
  seededRepositoryTest('sorts by name either way', async ({ db }) => {
    const { apple, banana, cherry } = await threeIndicators(db, 'Wombat');

    expect(await sortedIds(db, 'Wombat', { column: 'name', descending: false })).toEqual([
      apple,
      banana,
      cherry,
    ]);
    expect(await sortedIds(db, 'Wombat', { column: 'name', descending: true })).toEqual([
      cherry,
      banana,
      apple,
    ]);
  });

  seededRepositoryTest(
    'sorts by publishing date either way, with no date last both ways',
    async ({ db }) => {
      const { apple, banana, cherry } = await threeIndicators(db, 'Wallaby');

      expect(await sortedIds(db, 'Wallaby', { column: 'pubdate', descending: false })).toEqual([
        banana,
        apple,
        cherry,
      ]);
      expect(await sortedIds(db, 'Wallaby', { column: 'pubdate', descending: true })).toEqual([
        apple,
        banana,
        cherry,
      ]);
    },
  );

  seededRepositoryTest(
    'sorts a live indicator by when it was published while its update has no date',
    async ({ db }) => {
      const { apple, banana, cherry } = await threeIndicators(db, 'Bandicoot');
      const { indicatorId: live } = await indicatorWithTwoPublications(db, 'Bandicoot date');

      expect(await sortedIds(db, 'Bandicoot', { column: 'pubdate', descending: false })).toEqual([
        live,
        banana,
        apple,
        cherry,
      ]);
    },
  );

  seededRepositoryTest(
    'sorts by team and by creator, keeping the newest edit first within a tie',
    async ({ db }) => {
      const { apple, banana, cherry } = await threeIndicators(db, 'Echidna');

      expect(await sortedIds(db, 'Echidna', { column: 'team', descending: true })).toEqual([
        banana,
        cherry,
        apple,
      ]);

      // Casey Patel, the other actor, wrote banana; Sam Taylor, the actor, wrote the rest.
      expect(await sortedIds(db, 'Echidna', { column: 'creator', descending: false })).toEqual([
        banana,
        cherry,
        apple,
      ]);
    },
  );

  seededRepositoryTest(
    'sorts by indicator status as its label reads, Live before New',
    async ({ db }) => {
      await threeIndicators(db, 'Dingo');
      const { indicatorId: live } = await indicatorWithTwoPublications(db, 'Dingo status');

      expect((await sortedIds(db, 'Dingo', { column: 'status', descending: false }))[0]).toBe(live);
      expect((await sortedIds(db, 'Dingo', { column: 'status', descending: true })).at(-1)).toBe(
        live,
      );
    },
  );

  seededRepositoryTest('sorts by every column either way', async ({ db }) => {
    const { apple, banana, cherry } = await threeIndicators(db, 'Possum');

    for (const column of INDICATOR_SORT_COLUMNS) {
      for (const descending of [false, true]) {
        expect((await sortedIds(db, 'Possum', { column, descending })).sort()).toEqual(
          [apple, banana, cherry].sort(),
        );
      }
    }
  });
});

describe('sorting the queues', () => {
  async function submitted(db: Database, name: string, publishAt: Date) {
    const created = await newDraft(db, name);
    await submitIndicator(db, created.indicatorId, await completeDraft(db, created), AS_ACTOR);
    await setPublishingDate(db, created.versionId, publishAt);
    return created.indicatorId;
  }

  seededRepositoryTest(
    "sorts an IMRG manager's unassigned and assigned lists apart",
    async ({ db }) => {
      const waitingLate = await submitted(db, 'Quokka waiting a', new Date('2031-06-01T00:00:00Z'));
      const waitingEarly = await submitted(
        db,
        'Quokka waiting b',
        new Date('2031-05-01T00:00:00Z'),
      );
      const assignedA = await submitted(db, 'Quokka assigned a', new Date('2031-04-01T00:00:00Z'));
      const assignedB = await submitted(db, 'Quokka assigned b', new Date('2031-03-01T00:00:00Z'));
      for (const id of [assignedA, assignedB]) {
        await assignReviewers(
          db,
          id,
          {
            submissionNumber: 1,
            previousReviewerIds: [],
            reviewerIds: [FAKE_USER_IDS.imrgReviewer],
          },
          { userId: FAKE_USER_IDS.imrgManager, requestId: null },
        );
      }

      const { unassigned, assigned } = await listIndicatorsUnderReview(
        db,
        EVERY_INDICATOR,
        'Quokka',
        {
          unassigned: { column: 'pubdate', descending: false },
          assigned: { column: 'name', descending: true },
        },
      );

      expect(unassigned.map((row) => row.id)).toEqual([waitingEarly, waitingLate]);
      expect(assigned.map((row) => row.id)).toEqual([assignedB, assignedA]);
    },
  );

  seededRepositoryTest(
    'sorts the scheduled list by the column asked for instead of its soonest date',
    async ({ db }) => {
      const first = await scheduledDraft(db, 'Platypus a');
      const second = await scheduledDraft(db, 'Platypus b');

      const ids = (
        await listIndicatorsScheduled(db, EVERY_INDICATOR, 'Platypus', {
          column: 'name',
          descending: true,
        })
      ).map((row) => row.id);

      expect(ids).toEqual([second.indicatorId, first.indicatorId]);
    },
  );
});

describe('the publishing status label in SQL', () => {
  /** Every combination of the columns the status is worked out from, possible or not. */
  function everyState(): PublishingState[] {
    const states: PublishingState[] = [];
    for (const indicatorStatus of indicatorStatusSchema.options) {
      for (const draftStatus of [null, ...draftStatusSchema.options]) {
        for (const draftSubmissionStatus of [null, ...draftSubmissionStatusSchema.options]) {
          for (const draftResponseKind of [null, ...reviewResponseKindSchema.options]) {
            for (const draftUpdateDecision of [null, ...updateDecisionSchema.options]) {
              states.push({
                indicatorStatus,
                draftStatus,
                draftSubmissionStatus,
                draftResponseKind,
                draftUpdateDecision,
              });
            }
          }
        }
      }
    }
    return states;
  }

  seededRepositoryTest('reads as the web shows it, for every state', async ({ db }) => {
    const states = everyState();
    const values = states.map(
      (state, index) =>
        sql`(${index}::int, ${state.indicatorStatus}::text, ${state.draftStatus}::text, ${state.draftSubmissionStatus}::text, ${state.draftResponseKind}::text, ${state.draftUpdateDecision}::text)`,
    );
    const label = publishingStatusLabelSql({
      indicatorStatus: sql.raw('indicator_status'),
      draftStatus: sql.raw('draft_status'),
      draftSubmissionStatus: sql.raw('submission_status'),
      draftResponseKind: sql.raw('response_kind'),
      draftUpdateDecision: sql.raw('update_decision'),
    });

    const rows = await db.execute<{ index: number; label: string | null }>(sql`
      select index, ${label} as label
      from (values ${sql.join(values, sql`, `)})
        as state(index, indicator_status, draft_status, submission_status, response_kind, update_decision)
      order by index
    `);

    expect(rows.map((row) => row.label)).toEqual(
      states.map((state) => publishingStatus(state)?.label ?? null),
    );
  });
});

describe('sorting by publishing status and by reviewer', () => {
  async function submittedDraft(db: Database, name: string) {
    const created = await newDraft(db, name);
    await submitIndicator(db, created.indicatorId, await completeDraft(db, created), AS_ACTOR);
    return created.indicatorId;
  }

  async function assign(db: Database, id: string, reviewerIds: string[]) {
    await assignReviewers(
      db,
      id,
      { submissionNumber: 1, previousReviewerIds: [], reviewerIds },
      { userId: FAKE_USER_IDS.imrgManager, requestId: null },
    );
  }

  seededRepositoryTest(
    'sorts by publishing status as its label reads, either way',
    async ({ db }) => {
      const incomplete = (await newDraft(db, 'Bilby incomplete')).indicatorId;
      const pendingReview = await submittedDraft(db, 'Bilby pending review');
      const { indicatorId: published } = await indicatorWithTwoPublications(db, 'Bilby published');

      expect(await sortedIds(db, 'Bilby', { column: 'pubstatus', descending: false })).toEqual([
        incomplete,
        pendingReview,
        published,
      ]);
      expect(await sortedIds(db, 'Bilby', { column: 'pubstatus', descending: true })).toEqual([
        published,
        pendingReview,
        incomplete,
      ]);
    },
  );

  seededRepositoryTest(
    "sorts the assigned list by each draft's first reviewer by name",
    async ({ db }) => {
      // Jamie Evans is the IMRG reviewer, and Morgan Hughes the publisher who also reviews.
      const morganOnly = await submittedDraft(db, 'Kowari a');
      const morganAndJamie = await submittedDraft(db, 'Kowari b');
      await assign(db, morganOnly, [FAKE_USER_IDS.publisherAndReviewer]);
      await assign(db, morganAndJamie, [
        FAKE_USER_IDS.publisherAndReviewer,
        FAKE_USER_IDS.imrgReviewer,
      ]);

      const sorted = async (descending: boolean) =>
        (
          await listIndicatorsUnderReview(db, EVERY_INDICATOR, 'Kowari', {
            assigned: { column: 'reviewer', descending },
          })
        ).assigned.map((row) => row.id);

      expect(await sorted(false)).toEqual([morganAndJamie, morganOnly]);
      expect(await sorted(true)).toEqual([morganOnly, morganAndJamie]);
    },
  );
});
