# Indicator workflow

How an indicator moves from a draft to publication, and who moves it. Each box is named by the
publishing status the service shows for it. Each arrow names who takes the step and what they do in
the service.

The states and steps come from the step table in `@fphd/internal-workflow`. Run
`pnpm --filter @fphd/internal-web-features workflow-diagram` to write this file. A unit test fails
when the file differs from what the command would write. The same command writes each diagram as an
SVG image beside this file, which the publisher guidance shows. The spaces in the diagrams' labels
are non-breaking, so GitHub draws each line of a label as the generator wrote it.

## New indicator

```mermaid
stateDiagram-v2
  state "Status: <b>Incomplete</b><br/>Publisher can edit" as draft_unlocked_none
  state "Status: <b>Pending review</b><br/>Waiting for reviewers" as draft_locked_submitted
  state "Status: <b>Pending review</b><br/>Reviewers assigned" as draft_locked_in_review
  state "Status: <b>Revisions or clarifications advised</b><br/>or <b>Minor revisions needed</b><br/>or <b>Major revisions needed</b><br/>Publisher can edit" as draft_unlocked_changes_requested
  state "Status: <b>Pending scheduling</b>" as draft_locked_approved
  state "Status: <b>Publishing scheduled</b>" as scheduled_locked_approved
  state "Status: <b>Published</b>" as published_locked_approved
  state "Deleted" as deleted
  [*] --> draft_unlocked_none
  draft_unlocked_none --> deleted : Publisher: Discard draft<br/>If it has not been submitted,<br/>or has been withdrawn
  draft_unlocked_none --> draft_locked_submitted : Publisher: Submit for<br/>approval
  draft_locked_submitted --> draft_unlocked_none : Publisher: Withdraw<br/>submission
  draft_locked_submitted --> draft_locked_in_review : IMRG manager: Assign<br/>reviewers to indicator
  draft_locked_in_review --> draft_locked_in_review : IMRG manager: Change<br/>reviewers for this indicator
  draft_locked_in_review --> draft_unlocked_changes_requested : Reviewer: Review response<br/>(Pre-IMRG meeting feedback)
  draft_locked_in_review --> draft_unlocked_changes_requested : Reviewer: Review response<br/>(IMRG decision: Minor or<br/>major revisions needed)
  draft_locked_in_review --> draft_locked_approved : Reviewer: Review response<br/>(IMRG decision: Approved)
  draft_unlocked_changes_requested --> draft_locked_submitted : Publisher: Respond to<br/>revisions, then resubmit<br/>If none of its reviewers can<br/>review it again
  draft_unlocked_changes_requested --> draft_locked_in_review : Publisher: Respond to<br/>revisions, then resubmit<br/>Goes back to the same<br/>reviewers
  draft_locked_approved --> scheduled_locked_approved : Core team: Confirm<br/>publication date
  scheduled_locked_approved --> scheduled_locked_approved : Core team: Change<br/>publication date
  scheduled_locked_approved --> published_locked_approved : Automatic: Publish on the<br/>confirmed date
  published_locked_approved --> [*]
  deleted --> [*]
```

## Update to a live indicator

```mermaid
stateDiagram-v2
  state "Status: <b>Update incomplete</b><br/>Publisher can edit" as draft_unlocked_none
  state "Status: <b>Update pending decision</b>" as draft_locked_submitted_none
  state "Status: <b>Update pending review</b><br/>Waiting for reviewers" as draft_locked_submitted_imrg_review
  state "Status: <b>Revisions or clarifications needed</b><br/>Publisher can edit" as draft_unlocked_changes_requested
  state "Status: <b>Update pending scheduling</b>" as draft_locked_approved
  state "Status: <b>Update pending review</b><br/>Reviewers assigned" as draft_locked_in_review_imrg_review
  state "Status: <b>Update publishing scheduled</b>" as scheduled_locked_approved
  state "Status: <b>Published</b>" as published_locked_approved
  [*] --> published_locked_approved
  published_locked_approved --> draft_unlocked_none : Publisher: Update indicator
  draft_unlocked_none --> published_locked_approved : Publisher: Discard draft<br/>If it has not been submitted,<br/>or has been withdrawn
  draft_unlocked_none --> draft_locked_submitted_none : Publisher: Submit for review
  draft_locked_submitted_none --> draft_unlocked_none : Publisher: Withdraw<br/>submission
  draft_locked_submitted_none --> draft_locked_submitted_imrg_review : Core team: Confirm update<br/>decision (IMRG review)
  draft_locked_submitted_none --> draft_unlocked_changes_requested : Core team: Confirm update<br/>decision (Request revisions)
  draft_locked_submitted_none --> draft_locked_approved : Core team: Confirm update<br/>decision (Publish)
  draft_locked_submitted_imrg_review --> draft_unlocked_none : Publisher: Withdraw<br/>submission
  draft_locked_submitted_imrg_review --> draft_locked_in_review_imrg_review : IMRG manager: Assign<br/>reviewer to indicator
  draft_unlocked_changes_requested --> draft_locked_submitted_none : Publisher: Respond to<br/>requested revisions, then<br/>resubmit
  draft_locked_approved --> scheduled_locked_approved : Core team: Confirm<br/>publication date
  draft_locked_in_review_imrg_review --> draft_locked_in_review_imrg_review : IMRG manager: Change<br/>reviewer for this update
  draft_locked_in_review_imrg_review --> draft_unlocked_changes_requested : Reviewer: Review response<br/>(Update cannot be published<br/>yet)
  draft_locked_in_review_imrg_review --> draft_locked_approved : Reviewer: Review response<br/>(Update can be published)
  scheduled_locked_approved --> scheduled_locked_approved : Core team: Change<br/>publication date
  scheduled_locked_approved --> published_locked_approved : Automatic: Publish on the<br/>confirmed date
```
