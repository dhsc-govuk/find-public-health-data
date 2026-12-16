CREATE TABLE "topic_content" (
	"topic_id" uuid PRIMARY KEY NOT NULL,
	"official_statistics" text,
	"reports" text,
	"regional_and_local" text,
	"other_information" text
);
--> statement-breakpoint
ALTER TABLE "audit_log" DROP CONSTRAINT "audit_log_action_check";--> statement-breakpoint
ALTER TABLE "topic_content" ADD CONSTRAINT "topic_content_topic_id_topic_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."topic"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_action_check" CHECK ("audit_log"."action" IN ('topic.created', 'topic.updated', 'topic.deleted', 'topic.published', 'topic.retired', 'topic.unretired', 'topic.indicators_tagged', 'topic.indicator_untagged', 'topic.indicator_highlighted', 'topic.indicator_unhighlighted', 'topic.page_content_changed', 'subtopic.created', 'subtopic.updated', 'subtopic.deleted', 'indicator.draft_created', 'indicator.draft_updated', 'indicator.draft_created_from_published', 'indicator.draft_discarded', 'indicator.data_table_confirmed', 'indicator.submitted', 'indicator.submission_withdrawn', 'indicator.update_sent_to_imrg', 'indicator.update_revisions_requested', 'indicator.update_approved', 'indicator.reviewers_assigned', 'indicator.review_feedback_given', 'indicator.changes_requested', 'indicator.approved', 'indicator.resubmitted', 'indicator.revision_response_updated', 'indicator.publication_scheduled', 'indicator.publication_date_changed', 'indicator.published', 'indicator.tagged_from_topic', 'indicator.untagged_from_topic', 'indicator.review_note_added', 'indicator.review_note_updated', 'upload_batch.loaded', 'upload_batch.refused', 'upload_batch.deleted'));--> statement-breakpoint
-- A topic's page content shows on the public site only while the topic is live.
CREATE VIEW published.topic_content AS
SELECT c.topic_id, c.official_statistics, c.reports, c.regional_and_local, c.other_information
FROM topic_content c
JOIN published.topic t ON t.id = c.topic_id;--> statement-breakpoint
GRANT SELECT ON published.topic_content TO public_api, internal_api;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON topic_content TO internal_api;--> statement-breakpoint
-- Diabetes's page content was written in the public API's code. It moves here, for a database
-- that already holds the topic. The core data import brings the same content to a new database.
-- The description changes only while it is still the one the core data import gave it, so an
-- edit an admin has made is kept.
UPDATE topic
SET description = 'Diabetes is one of the most common long-term conditions. More than 3 million people in England have it. Managing and monitoring it well can reduce illness and early death.'
WHERE id = '019f93b8-2b47-75d0-b03a-edb8e3fdd4b8'
  AND description = 'Diabetes prevalence and risk, care and treatment, and complications.';--> statement-breakpoint
INSERT INTO topic_content (topic_id, official_statistics, reports, regional_and_local, other_information)
SELECT
  id,
  '- [Diabetes official statistical release, April 2026](https://www.gov.uk/government/statistics/diabetes-profile-update-april-2026)
- [Diabetes official statistical release, March 2025](https://www.gov.uk/government/statistics/diabetes-profile-update-march-2025)',
  NULL,
  '- [Health of the region explorer](https://app.powerbi.com/view?r=eyJrIjoiZDkwZGU1MzctNDRhOC00NDVlLTk0ODEtNjQwOGVhMGExY2YyIiwidCI6ImVlNGUxNDk5LTRhMzUtNGIyZS1hZDQ3LTVmM2NmOWRlODY2NiIsImMiOjh9) (Power BI dashboard, May 2026)',
  '- [Diabetes on GOV.UK](https://www.gov.uk/health-and-social-care/diabetes)'
FROM topic
WHERE id = '019f93b8-2b47-75d0-b03a-edb8e3fdd4b8'
ON CONFLICT DO NOTHING;
