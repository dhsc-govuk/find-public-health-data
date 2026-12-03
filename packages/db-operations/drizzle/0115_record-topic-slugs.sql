CREATE TABLE "topic_slug" (
	"slug" text PRIMARY KEY NOT NULL,
	"topic_id" uuid NOT NULL
);
--> statement-breakpoint
ALTER TABLE "topic_slug" ADD CONSTRAINT "topic_slug_topic_id_topic_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."topic"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_topic_slug_topic" ON "topic_slug" USING btree ("topic_id");--> statement-breakpoint
-- Every topic starts with its current slug. Earlier slugs were never recorded, so they stay lost.
INSERT INTO "topic_slug" ("slug", "topic_id") SELECT "slug", "id" FROM "topic";--> statement-breakpoint
CREATE VIEW published.topic_slug AS SELECT slug, topic_id FROM topic_slug;--> statement-breakpoint
GRANT SELECT ON published.topic_slug TO public_api, internal_api;--> statement-breakpoint
-- The topic admin records a new slug, and reads its owner to tell a topic's own earlier slug
-- from one another topic holds.
GRANT SELECT, INSERT ON topic_slug TO internal_api;
