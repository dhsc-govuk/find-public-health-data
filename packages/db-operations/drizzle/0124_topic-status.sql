ALTER TABLE "audit_log" DROP CONSTRAINT "audit_log_action_check";--> statement-breakpoint
ALTER TABLE "topic" ADD COLUMN "published_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "topic" ADD COLUMN "retired_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_action_check" CHECK ("audit_log"."action" IN ('topic.created', 'topic.updated', 'topic.deleted', 'topic.published', 'topic.retired', 'topic.unretired', 'subtopic.created', 'subtopic.updated', 'subtopic.deleted', 'indicator.draft_created', 'indicator.draft_updated', 'indicator.draft_created_from_published', 'indicator.draft_discarded', 'indicator.data_table_confirmed', 'indicator.submitted', 'indicator.submission_withdrawn', 'indicator.update_sent_to_imrg', 'indicator.update_revisions_requested', 'indicator.update_approved', 'indicator.reviewers_assigned', 'indicator.review_feedback_given', 'indicator.changes_requested', 'indicator.approved', 'indicator.resubmitted', 'indicator.revision_response_updated', 'indicator.publication_scheduled', 'indicator.publication_date_changed', 'indicator.published', 'indicator.review_note_added', 'indicator.review_note_updated', 'upload_batch.loaded', 'upload_batch.refused', 'upload_batch.deleted'));--> statement-breakpoint
ALTER TABLE "topic" ADD CONSTRAINT "topic_retired_after_published" CHECK ("topic"."retired_at" IS NULL OR "topic"."published_at" IS NOT NULL);--> statement-breakpoint
-- Every topic so far has been live, so each stays live from when it was added.
UPDATE "topic" SET "published_at" = "created_at";--> statement-breakpoint
-- The published views show live topics only: published and not retired. A draft or retired
-- topic's page is then not found, it leaves the topic list and the search filters, and indicator
-- pages stop naming it. Its links stay in the tables, so publishing or unretiring it brings them
-- back.
DROP VIEW published.indicator_subtopic;--> statement-breakpoint
DROP VIEW published.indicator_topic;--> statement-breakpoint
DROP VIEW published.subtopic;--> statement-breakpoint
DROP VIEW published.topic_slug;--> statement-breakpoint
DROP VIEW published.topic;--> statement-breakpoint
CREATE VIEW published.topic AS
SELECT id, slug, title, description, created_at, updated_at
FROM topic
WHERE published_at IS NOT NULL AND retired_at IS NULL;--> statement-breakpoint
CREATE VIEW published.topic_slug AS
SELECT s.slug, s.topic_id
FROM topic_slug s
JOIN published.topic t ON t.id = s.topic_id;--> statement-breakpoint
CREATE VIEW published.subtopic AS
SELECT s.id, s.topic_id, s.slug, s.title, s.created_at, s.updated_at
FROM subtopic s
JOIN published.topic t ON t.id = s.topic_id;--> statement-breakpoint
CREATE VIEW published.indicator_topic AS
SELECT cpv.indicator_id, it.topic_id
FROM indicator_version_topic it
JOIN current_published_version cpv ON cpv.id = it.indicator_version_id
JOIN published.topic t ON t.id = it.topic_id;--> statement-breakpoint
CREATE VIEW published.indicator_subtopic AS
SELECT cpv.indicator_id, s.topic_id, s.subtopic_id
FROM indicator_version_subtopic s
JOIN current_published_version cpv ON cpv.id = s.indicator_version_id
JOIN published.topic t ON t.id = s.topic_id;--> statement-breakpoint
GRANT SELECT ON published.topic, published.topic_slug, published.subtopic, published.indicator_topic, published.indicator_subtopic TO public_api, internal_api;--> statement-breakpoint
-- Retiring replaces deleting, so the internal API no longer deletes topics.
REVOKE DELETE ON topic FROM internal_api;
