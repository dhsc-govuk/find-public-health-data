CREATE TABLE "observation_superseded" (
	"observation_id" uuid NOT NULL,
	"superseded_by" uuid NOT NULL,
	"change_type" text NOT NULL,
	CONSTRAINT "observation_superseded_observation_id_superseded_by_pk" PRIMARY KEY("observation_id","superseded_by"),
	CONSTRAINT "observation_superseded_change_type_check" CHECK ("observation_superseded"."change_type" IN ('revised', 'corrected'))
);
--> statement-breakpoint
CREATE TABLE "indicator_version_batch" (
	"indicator_version_id" uuid NOT NULL,
	"position" smallint NOT NULL,
	"upload_batch_id" uuid NOT NULL,
	"indicator_id" uuid NOT NULL,
	CONSTRAINT "indicator_version_batch_indicator_version_id_position_pk" PRIMARY KEY("indicator_version_id","position"),
	CONSTRAINT "indicator_version_batch_upload_batch_version_unique" UNIQUE("upload_batch_id","indicator_version_id"),
	CONSTRAINT "indicator_version_batch_position_check" CHECK ("indicator_version_batch"."position" >= 0)
);
--> statement-breakpoint
ALTER TABLE "upload_batch" ADD COLUMN "update_kinds" text[];--> statement-breakpoint
ALTER TABLE "upload_batch" ADD COLUMN "added_count" integer;--> statement-breakpoint
ALTER TABLE "upload_batch" ADD COLUMN "revised_count" integer;--> statement-breakpoint
ALTER TABLE "upload_batch" ADD COLUMN "corrected_count" integer;--> statement-breakpoint
ALTER TABLE "upload_batch" ADD COLUMN "replaced_count" integer;--> statement-breakpoint
ALTER TABLE "upload_batch" ADD COLUMN "removed_count" integer;--> statement-breakpoint
ALTER TABLE "observation_superseded" ADD CONSTRAINT "observation_superseded_observation_fk" FOREIGN KEY ("observation_id") REFERENCES "public"."observation"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "observation_superseded" ADD CONSTRAINT "observation_superseded_superseded_by_fk" FOREIGN KEY ("superseded_by") REFERENCES "public"."upload_batch"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "indicator_version_batch" ADD CONSTRAINT "indicator_version_batch_version_fk" FOREIGN KEY ("indicator_version_id","indicator_id") REFERENCES "public"."indicator_version"("id","indicator_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "indicator_version_batch" ADD CONSTRAINT "indicator_version_batch_upload_batch_fk" FOREIGN KEY ("upload_batch_id","indicator_id") REFERENCES "public"."upload_batch"("id","indicator_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "upload_batch" ADD CONSTRAINT "upload_batch_update_kinds_check" CHECK ("upload_batch"."update_kinds" = ARRAY['replace']::text[] OR (cardinality("upload_batch"."update_kinds") > 0 AND "upload_batch"."update_kinds" <@ ARRAY['add', 'revise', 'correct']::text[]));--> statement-breakpoint
-- Each published version's list holds the one batch it points at, so it shows the same data as
-- before. Drafts get no list here. The app that runs until this deployment finishes doesn't know
-- about the lists. It deletes a draft's batch when the publisher uploads another file or discards
-- the draft, and a list that named the batch would stop it. It never deletes a published
-- version's batch.
INSERT INTO "indicator_version_batch" ("indicator_version_id", "position", "upload_batch_id", "indicator_id")
SELECT "id", 0, "upload_batch_id", "indicator_id"
FROM "indicator_version"
WHERE "status" = 'published' AND "upload_batch_id" IS NOT NULL;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "indicator_version_batch", "observation_superseded" TO internal_api;--> statement-breakpoint
-- 0131 explains why the internal API needs MAINTAIN on a table it analyzes.
GRANT MAINTAIN ON "observation_superseded" TO internal_api;
