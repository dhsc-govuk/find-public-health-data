# Indicator workflow

Every state an indicator's draft version can reach, and the steps between them, as the step table in
[`src/indicator-workflow.ts`](src/indicator-workflow.ts) allows. Each arrow names the step and
summarises the table's rules for it. The diagrams leave out who may take a step and the
preconditions each step checks for itself, which live outside the table.

Each state shows:

- `status`: the draft version's status: `draft`, `scheduled` or `published`.
- `editable`: whether the publisher can edit the draft. Submitting it locks it for review.
- `stage`: the status of its latest submission, or `draft` before its first one.
- `triage`: for an update, whether the core team sent the latest submission to IMRG (`imrg_yes` or
  `imrg_no`), or `pending` before they decide. It appears only where some step checks it.

Run `pnpm --filter @fphd/internal-workflow workflow-diagram` to write this file from the table. A
unit test fails when the file differs from what the command would write.

## New indicator

A new indicator's draft, from its first submission to the publication of its first version.

```mermaid
stateDiagram-v2
  state "status: draft<br/>editable: true<br/>stage: draft" as draft_unlocked_none
  state "status: draft<br/>editable: false<br/>stage: submitted" as draft_locked_submitted
  state "status: draft<br/>editable: true<br/>stage: withdrawn" as draft_unlocked_withdrawn
  state "status: draft<br/>editable: false<br/>stage: in_review" as draft_locked_in_review
  state "status: draft<br/>editable: true<br/>stage: changes_requested" as draft_unlocked_changes_requested
  state "status: draft<br/>editable: false<br/>stage: approved" as draft_locked_approved
  state "status: scheduled<br/>editable: false<br/>stage: approved" as scheduled_locked_approved
  state "status: published<br/>editable: false<br/>stage: approved" as published_locked_approved
  [*] --> draft_unlocked_none
  draft_unlocked_none --> draft_locked_submitted : Submit<br/>Unlocked draft with no submission, or a withdrawn one
  draft_locked_submitted --> draft_unlocked_withdrawn : Withdraw<br/>Submitted, before reviewers are assigned
  draft_locked_submitted --> draft_locked_in_review : Assign reviewers<br/>Submitted or in review (an update once sent to IMRG)
  draft_unlocked_withdrawn --> draft_locked_submitted : Submit<br/>Unlocked draft with no submission, or a withdrawn one
  draft_locked_in_review --> draft_locked_in_review : Assign reviewers<br/>Submitted or in review (an update once sent to IMRG)
  draft_locked_in_review --> draft_unlocked_changes_requested : Give feedback<br/>In review (an update once sent to IMRG)
  draft_locked_in_review --> draft_unlocked_changes_requested : Request changes<br/>New indicator in review only
  draft_locked_in_review --> draft_locked_approved : Approve<br/>In review (an update once sent to IMRG)
  draft_unlocked_changes_requested --> draft_locked_submitted : Resubmit with no reviewers to carry<br/>Unlocked draft with changes requested
  draft_unlocked_changes_requested --> draft_locked_in_review : Resubmit with reviewers carried over<br/>Unlocked draft with changes requested
  draft_locked_approved --> scheduled_locked_approved : Schedule<br/>Approved and locked draft
  scheduled_locked_approved --> scheduled_locked_approved : Change publication date<br/>Scheduled, until published
  scheduled_locked_approved --> published_locked_approved : Publish<br/>Scheduled, at its publication time
  published_locked_approved --> [*]
```

## Update to a live indicator

An update to a live indicator, from its first submission to its publication. The core team triages
each submission before IMRG reviewers can be assigned.

```mermaid
stateDiagram-v2
  state "status: draft<br/>editable: true<br/>stage: draft" as draft_unlocked_none
  state "status: draft<br/>editable: false<br/>stage: submitted<br/>triage: pending" as draft_locked_submitted_none
  state "status: draft<br/>editable: true<br/>stage: withdrawn" as draft_unlocked_withdrawn
  state "status: draft<br/>editable: false<br/>stage: submitted<br/>triage: imrg_yes" as draft_locked_submitted_imrg_review
  state "status: draft<br/>editable: true<br/>stage: changes_requested" as draft_unlocked_changes_requested
  state "status: draft<br/>editable: false<br/>stage: approved" as draft_locked_approved
  state "status: draft<br/>editable: false<br/>stage: in_review<br/>triage: imrg_yes" as draft_locked_in_review_imrg_review
  state "status: scheduled<br/>editable: false<br/>stage: approved" as scheduled_locked_approved
  state "status: published<br/>editable: false<br/>stage: approved" as published_locked_approved
  [*] --> draft_unlocked_none
  draft_unlocked_none --> draft_locked_submitted_none : Submit<br/>Unlocked draft with no submission, or a withdrawn one
  draft_locked_submitted_none --> draft_unlocked_withdrawn : Withdraw<br/>Submitted, before reviewers are assigned
  draft_locked_submitted_none --> draft_locked_submitted_imrg_review : Send update to IMRG<br/>Update submitted, not yet decided
  draft_locked_submitted_none --> draft_unlocked_changes_requested : Request update revisions<br/>Update submitted, not yet decided
  draft_locked_submitted_none --> draft_locked_approved : Approve update<br/>Update submitted, not yet decided
  draft_unlocked_withdrawn --> draft_locked_submitted_none : Submit<br/>Unlocked draft with no submission, or a withdrawn one
  draft_locked_submitted_imrg_review --> draft_unlocked_withdrawn : Withdraw<br/>Submitted, before reviewers are assigned
  draft_locked_submitted_imrg_review --> draft_locked_in_review_imrg_review : Assign reviewers<br/>Submitted or in review (an update once sent to IMRG)
  draft_unlocked_changes_requested --> draft_locked_submitted_none : Resubmit<br/>Unlocked draft with changes requested
  draft_locked_approved --> scheduled_locked_approved : Schedule<br/>Approved and locked draft
  draft_locked_in_review_imrg_review --> draft_locked_in_review_imrg_review : Assign reviewers<br/>Submitted or in review (an update once sent to IMRG)
  draft_locked_in_review_imrg_review --> draft_unlocked_changes_requested : Give feedback<br/>In review (an update once sent to IMRG)
  draft_locked_in_review_imrg_review --> draft_locked_approved : Approve<br/>In review (an update once sent to IMRG)
  scheduled_locked_approved --> scheduled_locked_approved : Change publication date<br/>Scheduled, until published
  scheduled_locked_approved --> published_locked_approved : Publish<br/>Scheduled, at its publication time
  published_locked_approved --> [*]
```
