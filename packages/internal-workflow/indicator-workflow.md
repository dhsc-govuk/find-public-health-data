# Indicator workflow

Every state an indicator's draft version can reach, and the steps between them, as the step table in
[`src/indicator-workflow.ts`](src/indicator-workflow.ts) allows. Each arrow names the step and
summarises the table's rules for it. The diagrams leave out who may take a step and the
preconditions each step checks for itself, which live outside the table.

Run `pnpm --filter @fphd/internal-workflow workflow-diagram` to write this file from the table. A
unit test fails when the file differs from what the command would write.

## New indicator

A new indicator's draft, from its first submission to the publication of its first version.

```mermaid
stateDiagram-v2
  state "draft, unlocked<br/>submission: none" as draft_unlocked_none
  state "draft, locked<br/>submission: submitted" as draft_locked_submitted
  state "draft, unlocked<br/>submission: withdrawn" as draft_unlocked_withdrawn
  state "draft, locked<br/>submission: in_review" as draft_locked_in_review
  state "draft, unlocked<br/>submission: changes_requested" as draft_unlocked_changes_requested
  state "draft, locked<br/>submission: approved" as draft_locked_approved
  state "scheduled, locked<br/>submission: approved" as scheduled_locked_approved
  state "published, locked<br/>submission: approved" as published_locked_approved
  [*] --> draft_unlocked_none
  draft_unlocked_none --> draft_locked_submitted : submit<br/>Unlocked draft with no submission, or a withdrawn one
  draft_locked_submitted --> draft_unlocked_withdrawn : withdraw<br/>Submitted, before reviewers are assigned
  draft_locked_submitted --> draft_locked_in_review : assign_reviewers<br/>Submitted or in review (an update once sent to IMRG)
  draft_unlocked_withdrawn --> draft_locked_submitted : submit<br/>Unlocked draft with no submission, or a withdrawn one
  draft_locked_in_review --> draft_locked_in_review : assign_reviewers<br/>Submitted or in review (an update once sent to IMRG)
  draft_locked_in_review --> draft_unlocked_changes_requested : give_feedback<br/>In review (an update once sent to IMRG)
  draft_locked_in_review --> draft_unlocked_changes_requested : request_changes<br/>New indicator in review only
  draft_locked_in_review --> draft_locked_approved : approve<br/>In review (an update once sent to IMRG)
  draft_unlocked_changes_requested --> draft_locked_submitted : resubmit with no reviewers to carry<br/>Unlocked draft with changes requested
  draft_unlocked_changes_requested --> draft_locked_in_review : resubmit with reviewers carried over<br/>Unlocked draft with changes requested
  draft_locked_approved --> scheduled_locked_approved : schedule<br/>Approved and locked draft
  scheduled_locked_approved --> scheduled_locked_approved : change_publication_date<br/>Scheduled, until published
  scheduled_locked_approved --> published_locked_approved : publish<br/>Scheduled, at its publication time
  published_locked_approved --> [*]
```

## Update to a live indicator

An update to a live indicator, from its first submission to its publication. The core team's
decision on the latest submission appears in a state only where some step checks it.

```mermaid
stateDiagram-v2
  state "draft, unlocked<br/>submission: none" as draft_unlocked_none
  state "draft, locked<br/>submission: submitted<br/>decision: none" as draft_locked_submitted_none
  state "draft, unlocked<br/>submission: withdrawn" as draft_unlocked_withdrawn
  state "draft, locked<br/>submission: submitted<br/>decision: imrg_review" as draft_locked_submitted_imrg_review
  state "draft, unlocked<br/>submission: changes_requested" as draft_unlocked_changes_requested
  state "draft, locked<br/>submission: approved" as draft_locked_approved
  state "draft, locked<br/>submission: in_review<br/>decision: imrg_review" as draft_locked_in_review_imrg_review
  state "scheduled, locked<br/>submission: approved" as scheduled_locked_approved
  state "published, locked<br/>submission: approved" as published_locked_approved
  [*] --> draft_unlocked_none
  draft_unlocked_none --> draft_locked_submitted_none : submit<br/>Unlocked draft with no submission, or a withdrawn one
  draft_locked_submitted_none --> draft_unlocked_withdrawn : withdraw<br/>Submitted, before reviewers are assigned
  draft_locked_submitted_none --> draft_locked_submitted_imrg_review : send_update_to_imrg<br/>Update submitted, not yet decided
  draft_locked_submitted_none --> draft_unlocked_changes_requested : request_update_revisions<br/>Update submitted, not yet decided
  draft_locked_submitted_none --> draft_locked_approved : approve_update<br/>Update submitted, not yet decided
  draft_unlocked_withdrawn --> draft_locked_submitted_none : submit<br/>Unlocked draft with no submission, or a withdrawn one
  draft_locked_submitted_imrg_review --> draft_unlocked_withdrawn : withdraw<br/>Submitted, before reviewers are assigned
  draft_locked_submitted_imrg_review --> draft_locked_in_review_imrg_review : assign_reviewers<br/>Submitted or in review (an update once sent to IMRG)
  draft_unlocked_changes_requested --> draft_locked_submitted_none : resubmit<br/>Unlocked draft with changes requested
  draft_locked_approved --> scheduled_locked_approved : schedule<br/>Approved and locked draft
  draft_locked_in_review_imrg_review --> draft_locked_in_review_imrg_review : assign_reviewers<br/>Submitted or in review (an update once sent to IMRG)
  draft_locked_in_review_imrg_review --> draft_unlocked_changes_requested : give_feedback<br/>In review (an update once sent to IMRG)
  draft_locked_in_review_imrg_review --> draft_locked_approved : approve<br/>In review (an update once sent to IMRG)
  scheduled_locked_approved --> scheduled_locked_approved : change_publication_date<br/>Scheduled, until published
  scheduled_locked_approved --> published_locked_approved : publish<br/>Scheduled, at its publication time
  published_locked_approved --> [*]
```
