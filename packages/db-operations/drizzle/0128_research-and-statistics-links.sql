CREATE TABLE "indicator_version_research_link" (
	"indicator_version_id" uuid NOT NULL,
	"position" smallint NOT NULL,
	"url" text NOT NULL,
	"link_text" text NOT NULL,
	"added_in_version_id" uuid NOT NULL,
	CONSTRAINT "indicator_version_research_link_pkey" PRIMARY KEY("indicator_version_id","position"),
	CONSTRAINT "indicator_version_research_link_position_check" CHECK ("indicator_version_research_link"."position" >= 0)
);
--> statement-breakpoint
ALTER TABLE "indicator_version_submission_flag" DROP CONSTRAINT "indicator_version_submission_flag_task_key_check";--> statement-breakpoint
ALTER TABLE "indicator_version" ADD COLUMN "has_research_link" boolean;--> statement-breakpoint
ALTER TABLE "indicator_version_research_link" ADD CONSTRAINT "indicator_version_research_link_version_fk" FOREIGN KEY ("indicator_version_id") REFERENCES "public"."indicator_version"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "indicator_version_research_link" ADD CONSTRAINT "indicator_version_research_link_added_in_version_fk" FOREIGN KEY ("added_in_version_id") REFERENCES "public"."indicator_version"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_indicator_version_research_link_added_in_version_id" ON "indicator_version_research_link" USING btree ("added_in_version_id");--> statement-breakpoint
ALTER TABLE "indicator_version_submission_flag" ADD CONSTRAINT "indicator_version_submission_flag_task_key_check" CHECK ("indicator_version_submission_flag"."task_key" IN ('name', 'data-table', 'definition-and-rationale', 'polarity', 'format-and-sources', 'calculation', 'confidence-intervals', 'update-frequency', 'value-type-and-units', 'period-type', 'other-notes-and-caveats', 'publishing-date', 'benchmarking', 'sex-gender-and-ethnicity', 'ages', 'tagging', 'research-and-statistics-links', 'update-summary'));--> statement-breakpoint
CREATE VIEW published.indicator_research_link AS
SELECT cpv.indicator_id, l.position, l.url, l.link_text, added.published_at
FROM current_published_version cpv
JOIN indicator_version_research_link l ON l.indicator_version_id = cpv.id
JOIN indicator_version added ON added.id = l.added_in_version_id;--> statement-breakpoint
GRANT SELECT ON published.indicator_research_link TO public_api, internal_api;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON indicator_version_research_link TO internal_api;
