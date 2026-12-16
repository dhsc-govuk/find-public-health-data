CREATE TABLE "topic_highlight" (
	"topic_id" uuid NOT NULL,
	"indicator_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "topic_highlight_pk" PRIMARY KEY("topic_id","indicator_id")
);
--> statement-breakpoint
ALTER TABLE "audit_log" DROP CONSTRAINT "audit_log_action_check";--> statement-breakpoint
ALTER TABLE "topic_highlight" ADD CONSTRAINT "topic_highlight_topic_id_topic_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."topic"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "topic_highlight" ADD CONSTRAINT "topic_highlight_indicator_id_indicator_id_fk" FOREIGN KEY ("indicator_id") REFERENCES "public"."indicator"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_topic_highlight_indicator" ON "topic_highlight" USING btree ("indicator_id");--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_action_check" CHECK ("audit_log"."action" IN ('topic.created', 'topic.updated', 'topic.deleted', 'topic.published', 'topic.retired', 'topic.unretired', 'topic.indicators_tagged', 'topic.indicator_untagged', 'topic.indicator_highlighted', 'topic.indicator_unhighlighted', 'subtopic.created', 'subtopic.updated', 'subtopic.deleted', 'indicator.draft_created', 'indicator.draft_updated', 'indicator.draft_created_from_published', 'indicator.draft_discarded', 'indicator.data_table_confirmed', 'indicator.submitted', 'indicator.submission_withdrawn', 'indicator.update_sent_to_imrg', 'indicator.update_revisions_requested', 'indicator.update_approved', 'indicator.reviewers_assigned', 'indicator.review_feedback_given', 'indicator.changes_requested', 'indicator.approved', 'indicator.resubmitted', 'indicator.revision_response_updated', 'indicator.publication_scheduled', 'indicator.publication_date_changed', 'indicator.published', 'indicator.tagged_from_topic', 'indicator.untagged_from_topic', 'indicator.review_note_added', 'indicator.review_note_updated', 'upload_batch.loaded', 'upload_batch.refused', 'upload_batch.deleted'));--> statement-breakpoint
-- A highlight shows on the public site only while its topic is live and the indicator's published
-- version has the topic, so an update published without the topic hides it.
CREATE VIEW published.topic_highlight AS
SELECT h.topic_id, h.indicator_id
FROM topic_highlight h
JOIN current_published_version cpv ON cpv.indicator_id = h.indicator_id
JOIN indicator_version_topic it ON it.indicator_version_id = cpv.id AND it.topic_id = h.topic_id
JOIN published.topic t ON t.id = h.topic_id;--> statement-breakpoint
GRANT SELECT ON published.topic_highlight TO public_api, internal_api;--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON topic_highlight TO internal_api;--> statement-breakpoint
-- Diabetes's highlighted indicators were listed in code. They move here, each that the topic has.
-- The seed adds them again, because it reloads the indicators.
INSERT INTO topic_highlight (topic_id, indicator_id)
SELECT it.topic_id, i.id
FROM indicator i
JOIN current_published_version cpv ON cpv.indicator_id = i.id
JOIN indicator_version_topic it
  ON it.indicator_version_id = cpv.id AND it.topic_id = '019f93b8-2b47-75d0-b03a-edb8e3fdd4b8'
WHERE i.short_id IN (241, 93995, 94262, 94273)
ON CONFLICT DO NOTHING;
