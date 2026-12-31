import { type Database, schema, type Transaction } from '@fphd/db';
import type { Actor, AuditChanges } from '@fphd/db/audit-log';
import {
  type FlaggableTaskKey,
  type IndicatorTaskKey,
  isFlaggable,
} from '@fphd/utils/indicator-task-key';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';

const {
  indicatorVersionSubmission,
  indicatorVersionSubmissionFlag,
  indicatorVersionSubmissionResponse,
} = schema;

/** Whether any response to the submission flags a task the publisher has not saved since. */
export async function hasUnclearedFlag(tx: Transaction, submissionId: string): Promise<boolean> {
  const [flag] = await tx
    .select({ taskKey: indicatorVersionSubmissionFlag.taskKey })
    .from(indicatorVersionSubmissionFlag)
    .innerJoin(
      indicatorVersionSubmissionResponse,
      eq(indicatorVersionSubmissionResponse.id, indicatorVersionSubmissionFlag.responseId),
    )
    .where(
      and(
        eq(indicatorVersionSubmissionResponse.submissionId, submissionId),
        isNull(indicatorVersionSubmissionFlag.clearedAt),
      ),
    )
    .limit(1);
  return flag !== undefined;
}

/** The responses to the draft's latest submission, while that is sent back for changes. */
function openResponses(db: Database | Transaction, draftId: string) {
  const latest = db
    .select({ id: indicatorVersionSubmission.id })
    .from(indicatorVersionSubmission)
    .where(eq(indicatorVersionSubmission.indicatorVersionId, draftId))
    .orderBy(desc(indicatorVersionSubmission.number))
    .limit(1);
  return db
    .select({ id: indicatorVersionSubmissionResponse.id })
    .from(indicatorVersionSubmissionResponse)
    .innerJoin(
      indicatorVersionSubmission,
      eq(indicatorVersionSubmission.id, indicatorVersionSubmissionResponse.submissionId),
    )
    .where(
      and(
        eq(indicatorVersionSubmission.id, sql`(${latest})`),
        eq(indicatorVersionSubmission.status, 'changes_requested'),
      ),
    );
}

/** The flags on `task` that `clearFlag` would clear. */
function openFlag(db: Database | Transaction, draftId: string, task: FlaggableTaskKey) {
  return and(
    inArray(indicatorVersionSubmissionFlag.responseId, openResponses(db, draftId)),
    eq(indicatorVersionSubmissionFlag.taskKey, task),
    isNull(indicatorVersionSubmissionFlag.clearedAt),
  );
}

/** Whether a reviewer asked for revisions to `task` and the publisher has not saved it since. */
export async function isTaskFlagged(
  db: Database,
  draftId: string,
  task: FlaggableTaskKey,
): Promise<boolean> {
  return (await db.$count(indicatorVersionSubmissionFlag, openFlag(db, draftId, task))) > 0;
}

/**
 * Clears the flag on `task` that a response to the draft's latest submission left, while that
 * submission is sent back for changes: the publisher has saved the task, changed or not. Called
 * in the save's own transaction, which already holds the draft. Answers the audit change, empty
 * when there was no flag to clear.
 */
export async function clearFlag(
  tx: Transaction,
  draftId: string,
  task: IndicatorTaskKey,
  actor: Actor,
): Promise<AuditChanges> {
  // The notes for reviewers are never flagged, so their saves cost no statement.
  if (!isFlaggable(task)) return {};

  const cleared = await tx
    .update(indicatorVersionSubmissionFlag)
    .set({ clearedBy: actor.userId, clearedAt: sql`clock_timestamp()` })
    .where(openFlag(tx, draftId, task))
    .returning({ taskKey: indicatorVersionSubmissionFlag.taskKey });

  return cleared.length === 0 ? {} : { flags: { before: [task], after: [] } };
}
